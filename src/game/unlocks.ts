import { BONUS_TRACK_ORDER, LEGENDARY_CAR_IDS, STAGE_ORDER } from './stages';
import { CareerStats, StorageLike } from './stats';
import {
  BonusTrackId,
  CarId,
  LegendaryCarId,
  StageId,
  UNLOCKS_STORAGE_KEY,
} from './types';

export interface UnlockState {
  unlockedCars: LegendaryCarId[];
  unlockedBonusTracks: BonusTrackId[];
  clearedStages: StageId[];
  clearedBonusTracks: BonusTrackId[];
  defeatedSpecialBossTracks?: BonusTrackId[];
  escapedPolice3Stars: boolean;
  survivedPolice5Stars60s: boolean;
  timeAttackGhostsBeaten: number;
}

export interface UnlockEvaluationInput {
  stats: CareerStats;
  isRunValid?: boolean;
  clearedStageId?: StageId;
  clearedBonusTrackId?: BonusTrackId;
  defeatedSpecialBossTrackId?: BonusTrackId;
  maxSpeedKmh?: number;
  escapedPolice3Stars?: boolean;
  survivedPolice5Stars60s?: boolean;
  timeAttackGhostBeatenDelta?: number;
}

export interface UnlockEvaluationResult {
  state: UnlockState;
  newlyUnlockedCars: LegendaryCarId[];
  newlyUnlockedBonusTracks: BonusTrackId[];
}

export const TOTAL_LEGENDARY_CARS = LEGENDARY_CAR_IDS.length; // 25
export const TOTAL_BONUS_TRACKS = BONUS_TRACK_ORDER.length; // 5

export function createEmptyUnlockState(): UnlockState {
  return {
    unlockedCars: [],
    unlockedBonusTracks: [],
    clearedStages: [],
    clearedBonusTracks: [],
    defeatedSpecialBossTracks: [],
    escapedPolice3Stars: false,
    survivedPolice5Stars60s: false,
    timeAttackGhostsBeaten: 0,
  };
}

function getBrowserStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function uniqueSortedStages(list: unknown): StageId[] {
  if (!Array.isArray(list)) return [];
  const valid = new Set<StageId>();
  for (const item of list) {
    const num = Number(item);
    if (Number.isInteger(num) && num >= 1 && num <= STAGE_ORDER.length) {
      valid.add(num as StageId);
    }
  }
  return Array.from(valid).sort((a, b) => a - b);
}

function uniqueBonusTracks(list: unknown): BonusTrackId[] {
  if (!Array.isArray(list)) return [];
  const valid = new Set<BonusTrackId>();
  const allowed = new Set<string>(BONUS_TRACK_ORDER);
  for (const item of list) {
    if (typeof item === 'string' && allowed.has(item)) {
      valid.add(item as BonusTrackId);
    }
  }
  return BONUS_TRACK_ORDER.filter((id) => valid.has(id));
}

function uniqueLegendaryCars(list: unknown): LegendaryCarId[] {
  if (!Array.isArray(list)) return [];
  const valid = new Set<LegendaryCarId>();
  const allowed = new Set<string>(LEGENDARY_CAR_IDS);
  for (const item of list) {
    if (typeof item === 'string' && allowed.has(item)) {
      valid.add(item as LegendaryCarId);
    }
  }
  return LEGENDARY_CAR_IDS.filter((id) => valid.has(id));
}

export function sanitizeUnlockState(raw: Partial<UnlockState> | null | undefined): UnlockState {
  if (!raw || typeof raw !== 'object') return createEmptyUnlockState();
  return {
    unlockedCars: uniqueLegendaryCars(raw.unlockedCars),
    unlockedBonusTracks: uniqueBonusTracks(raw.unlockedBonusTracks),
    clearedStages: uniqueSortedStages(raw.clearedStages),
    clearedBonusTracks: uniqueBonusTracks(raw.clearedBonusTracks),
    defeatedSpecialBossTracks: uniqueBonusTracks(raw.defeatedSpecialBossTracks),
    escapedPolice3Stars: Boolean(raw.escapedPolice3Stars),
    survivedPolice5Stars60s: Boolean(raw.survivedPolice5Stars60s),
    timeAttackGhostsBeaten:
      typeof raw.timeAttackGhostsBeaten === 'number' &&
      Number.isFinite(raw.timeAttackGhostsBeaten) &&
      raw.timeAttackGhostsBeaten > 0
        ? Math.floor(raw.timeAttackGhostsBeaten)
        : 0,
  };
}

export function loadUnlockState(storage?: StorageLike | null): UnlockState {
  const store = getBrowserStorage(storage);
  if (!store) return createEmptyUnlockState();
  try {
    const raw = store.getItem(UNLOCKS_STORAGE_KEY);
    if (!raw) return createEmptyUnlockState();
    return sanitizeUnlockState(JSON.parse(raw) as Partial<UnlockState>);
  } catch {
    return createEmptyUnlockState();
  }
}

export function saveUnlockState(
  state: UnlockState,
  storage?: StorageLike | null
): UnlockState {
  const clean = sanitizeUnlockState(state);
  const store = getBrowserStorage(storage);
  if (store) {
    try {
      store.setItem(UNLOCKS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors
    }
  }
  return clean;
}

export function resetUnlockState(storage?: StorageLike | null): UnlockState {
  const empty = createEmptyUnlockState();
  return saveUnlockState(empty, storage);
}

export function isCarUnlocked(
  carId: CarId,
  stateOrList: UnlockState | readonly LegendaryCarId[]
): boolean {
  if (!(LEGENDARY_CAR_IDS as string[]).includes(carId)) {
    return true; // Base 6 cars are always unlocked
  }
  const list = Array.isArray(stateOrList) ? stateOrList : (stateOrList as UnlockState).unlockedCars;
  return list.includes(carId as LegendaryCarId);
}

export function isBonusTrackUnlocked(
  bonusId: BonusTrackId,
  stateOrList: UnlockState | readonly BonusTrackId[]
): boolean {
  if (bonusId === 'rio_de_janeiro') {
    return true;
  }
  const list = Array.isArray(stateOrList)
    ? stateOrList
    : (stateOrList as UnlockState).unlockedBonusTracks;
  return list.includes(bonusId);
}

/**
 * Evaluates all 25 Legendary Car unlock rules and 5 Special Track unlock rules
 * deterministically from cumulative career stats and stage/bonus completions.
 */
export function evaluateUnlocks(
  current: UnlockState,
  input: UnlockEvaluationInput
): UnlockEvaluationResult {
  const next = sanitizeUnlockState(current);
  if (input.isRunValid === false) {
    return {
      state: next,
      newlyUnlockedCars: [],
      newlyUnlockedBonusTracks: [],
    };
  }
  const clearedStageSet = new Set<StageId>(next.clearedStages);
  const clearedBonusSet = new Set<BonusTrackId>(next.clearedBonusTracks);
  const defeatedSpecialBossSet = new Set<BonusTrackId>(next.defeatedSpecialBossTracks ?? []);

  if (input.clearedStageId !== undefined) {
    clearedStageSet.add(input.clearedStageId);
  }
  if (input.clearedBonusTrackId !== undefined) {
    clearedBonusSet.add(input.clearedBonusTrackId);
  }
  if (input.defeatedSpecialBossTrackId !== undefined) {
    defeatedSpecialBossSet.add(input.defeatedSpecialBossTrackId);
  }
  if (input.escapedPolice3Stars) {
    next.escapedPolice3Stars = true;
  }
  if (input.survivedPolice5Stars60s) {
    next.survivedPolice5Stars60s = true;
  }
  if (input.timeAttackGhostBeatenDelta && input.timeAttackGhostBeatenDelta > 0) {
    next.timeAttackGhostsBeaten += Math.floor(input.timeAttackGhostBeatenDelta);
  }

  next.clearedStages = Array.from(clearedStageSet).sort((a, b) => a - b);
  next.clearedBonusTracks = BONUS_TRACK_ORDER.filter((id) => clearedBonusSet.has(id));
  next.defeatedSpecialBossTracks = BONUS_TRACK_ORDER.filter((id) => defeatedSpecialBossSet.has(id));

  const prevCars = new Set<LegendaryCarId>(next.unlockedCars);
  const prevTracks = new Set<BonusTrackId>(next.unlockedBonusTracks);
  const nextCars = new Set<LegendaryCarId>(next.unlockedCars);
  const nextTracks = new Set<BonusTrackId>(next.unlockedBonusTracks);

  const takedowns = input.stats.takedownsAndPileups;
  const maxSpeed = Math.max(input.stats.maxSpeedKmh, input.maxSpeedKmh ?? 0);
  const totalBossesDefeated = input.stats.rivalsDefeated + input.stats.nemesesDefeated;
  const recordedTimeAttackTracks = Object.keys(input.stats.timeAttackBestTimes).length;
  const ghostsBeaten = Math.max(next.timeAttackGhostsBeaten, recordedTimeAttackTracks);
  const allCampaignCleared = STAGE_ORDER.every((sid) => clearedStageSet.has(sid));
  const allTracksCleared =
    allCampaignCleared && BONUS_TRACK_ORDER.every((bid) => clearedBonusSet.has(bid));

  // --- 5 Special Tracks (26..30) ---
  // 26 (b1): Autobahn Fantasma — Vencer Ato I (Setor 05) ou 20 Takedowns
  if (takedowns >= 20 || clearedStageSet.has(5)) {
    nextTracks.add('b1');
  }
  // 27 (b2): Touge dos Deuses — Vencer Ato II (Setor 10), Especial 26 ou 35 Takedowns
  if (takedowns >= 35 || clearedStageSet.has(10) || clearedBonusSet.has('b1')) {
    nextTracks.add('b2');
  }
  // 28 (b3): Fuga do Cânion 666 — Vencer Ato III (Setor 15), Especial 27 ou 50 Takedowns
  if (takedowns >= 50 || clearedStageSet.has(15) || clearedBonusSet.has('b2')) {
    nextTracks.add('b3');
  }
  // 29 (b4): Rali da Meia-Noite — Vencer Ato IV (Setor 20), Especial 28 ou 65 Takedowns
  if (takedowns >= 65 || clearedStageSet.has(20) || clearedBonusSet.has('b3')) {
    nextTracks.add('b4');
  }
  // 30 (b5): Copa Tricolor - Serra da Tijuca — Vencer Ato V (Setor 25), Especial 29 ou 75 Takedowns
  if (takedowns >= 75 || clearedStageSet.has(25) || clearedBonusSet.has('b4')) {
    nextTracks.add('b5');
  }

  // --- 25 Legendary Original Cars (7..31) ---
  // 07. BLACKBIRD V8: 15 Takedowns totais
  if (takedowns >= 15) nextCars.add('blackbird_v8');
  // 08. CHRONO-85: Vencer Setor 05 ou Especial 27 (Touge dos Deuses) ou derrotar seu Nêmesis
  if (clearedStageSet.has(5) || clearedBonusSet.has('b2') || defeatedSpecialBossSet.has('b2')) {
    nextCars.add('chrono_85');
  }
  // 09. SHADOW-2000: Escapar da Polícia 3 estrelas
  if (next.escapedPolice3Stars) nextCars.add('shadow_2000');
  // 10. CHAMPS-53: Vencer Setor 05 Circuito Zona Sul (ou Setor 02)
  if (clearedStageSet.has(5) || clearedStageSet.has(2)) nextCars.add('champs_53');
  // 11. DOMINATOR R/T: 30 Takedowns totais
  if (takedowns >= 30) nextCars.add('dominator_rt');
  // 12. ECTO-59: Vencer Setor 09 Passo Stelvio
  if (clearedStageSet.has(9)) nextCars.add('ecto_59');
  // 13. AKINA EIGHT-SIX: Vencer Setor 12 Monte Haruna - Touge
  if (clearedStageSet.has(12)) nextCars.add('akina_86');
  // 14. MIDNIGHT DEVIL Z: Vencer Setor 11 Wangan Express
  if (clearedStageSet.has(11)) nextCars.add('midnight_devil_z');
  // 15. SILVERSTONE F1: Atingir 420 km/h
  if (maxSpeed >= 420) nextCars.add('silverstone_f1');
  // 16. COUNTACH LP-88: Vencer Setor 01 Ocean Drive '86
  if (clearedStageSet.has(1)) nextCars.add('countach_lp88');
  // 17. TESTA ROSSA 89: Vencer Setor 07 Riviera de Mônaco
  if (clearedStageSet.has(7)) nextCars.add('testa_rossa_89');
  // 18. AUTOBAHN KONIG: Vencer Setor 08 Autobahn Noturna
  if (clearedStageSet.has(8)) nextCars.add('autobahn_konig');
  // 19. WAR RIG V8: Vencer Setor 21 Desfiladeiro de Nevada
  if (clearedStageSet.has(21)) nextCars.add('war_rig_v8');
  // 20. CYBER KATANA: Vencer Setor 13 Distrito Neon
  if (clearedStageSet.has(13)) nextCars.add('cyber_katana');
  // 21. HAVANA CRUISER 59: Vencer Setor 14 Outback Escarlate
  if (clearedStageSet.has(14)) nextCars.add('havana_cruiser_59');
  // 22. SIBERIA RALLY PRO: Vencer Setor 18 ou Especial 29 (Rali da Meia-Noite) ou derrotar seu Nêmesis
  if (clearedStageSet.has(18) || clearedBonusSet.has('b4') || defeatedSpecialBossSet.has('b4')) {
    nextCars.add('siberia_rally_pro');
  }
  // 23. ENFORCER SWAT: Sobreviver 60s em Polícia 5 estrelas
  if (next.survivedPolice5Stars60s) nextCars.add('enforcer_swat');
  // 24. GOLIAS MONSTER: 75 Takedowns totais
  if (takedowns >= 75) nextCars.add('golias_monster');
  // 25. PHANTOM LMP: Vencer 5 Fantasmas no Time Attack
  if (ghostsBeaten >= 5) nextCars.add('phantom_lmp');
  // 26. DIABLO CANYON GT: Vencer Especial 28 (Fuga do Cânion 666) ou derrotar seu Nêmesis
  if (clearedBonusSet.has('b3') || defeatedSpecialBossSet.has('b3')) {
    nextCars.add('diablo_canyon_gt');
  }
  // 27. HYPERION 2099: Vencer Especial 26 (Autobahn Fantasma) ou derrotar seu Nêmesis
  if (clearedBonusSet.has('b1') || defeatedSpecialBossSet.has('b1')) {
    nextCars.add('hyperion_2099');
  }
  // 28. GOLDEN APEX: Completar todos os 25 Setores da Campanha
  if (allCampaignCleared) nextCars.add('golden_apex');
  // 29. NEMESIS X-1: Derrotar 10 Rivais/Chefes
  if (totalBossesDefeated >= 10) nextCars.add('nemesis_x1');
  // 30. OMEGA PROTOTYPE: Completar 100% das 30 Pistas
  if (allTracksCleared) nextCars.add('omega_prototype');
  // 31. APEX TRICOLOR EDITION: Vencer Especial 30 (Copa Tricolor) ou derrotar seu Nêmesis
  if (clearedBonusSet.has('b5') || defeatedSpecialBossSet.has('b5')) {
    nextCars.add('apex_tricolor');
  }

  next.unlockedCars = LEGENDARY_CAR_IDS.filter((id) => nextCars.has(id));
  next.unlockedBonusTracks = BONUS_TRACK_ORDER.filter((id) => nextTracks.has(id));

  const newlyUnlockedCars = next.unlockedCars.filter((id) => !prevCars.has(id));
  const newlyUnlockedBonusTracks = next.unlockedBonusTracks.filter((id) => !prevTracks.has(id));

  return {
    state: next,
    newlyUnlockedCars,
    newlyUnlockedBonusTracks,
  };
}
