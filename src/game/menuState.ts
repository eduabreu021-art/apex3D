import {
  BONUS_TRACK_ORDER,
  CAMPAIGN_ACTS,
  CarMeta,
  getCampaignOrder,
  getStageIdAtCampaignOrder,
  migrateLegacyUnlockRank,
  STAGE_ORDER,
  TOTAL_CAMPAIGN_TRACKS,
  TOTAL_TRACK_COUNT,
} from './stages';
import {
  CAMPAIGN_UNLOCK_STORAGE_KEY,
  GameMode,
  MenuStep,
  STAGE_RECORDS_STORAGE_KEY,
  StageId,
  StandardDifficulty,
} from './types';

const CAMPAIGN_UNLOCK_V2_KEY = 'apex96_campaign_unlock_v2';

export const MENU_STEP_ORDER: readonly MenuStep[] = ['title', 'mode', 'garage', 'track'];

export function nextMenuStep(step: MenuStep): MenuStep {
  const idx = MENU_STEP_ORDER.indexOf(step);
  if (idx < 0 || idx >= MENU_STEP_ORDER.length - 1) return step;
  return MENU_STEP_ORDER[idx + 1];
}

export function prevMenuStep(step: MenuStep): MenuStep {
  const idx = MENU_STEP_ORDER.indexOf(step);
  if (idx <= 0) return 'title';
  return MENU_STEP_ORDER[idx - 1];
}

export interface ModeOptionMeta {
  id: GameMode;
  label: string;
  badge: string;
  description: string;
}

export const GAME_MODE_OPTIONS: readonly ModeOptionMeta[] = [
  {
    id: 'arcade',
    label: 'CAMPANHA',
    badge: `${TOTAL_CAMPAIGN_TRACKS} SETORES · ${CAMPAIGN_ACTS.length} ATOS`,
    description: `Campanha Mundial em ${CAMPAIGN_ACTS.length} Atos (${TOTAL_CAMPAIGN_TRACKS} circuitos) + ${BONUS_TRACK_ORDER.length} pistas especiais.`,
  },
  {
    id: 'takedown',
    label: 'PERSEGUIÇÃO',
    badge: `${TOTAL_CAMPAIGN_TRACKS} RIVAIS`,
    description: `Duelo 1v1 contra os ${TOTAL_CAMPAIGN_TRACKS} Chefes Rivais. Sem polícia na pista!`,
  },
  {
    id: 'endless',
    label: 'FUGA INFINITA',
    badge: 'PROCURADO ★1–5',
    description: 'Sobrevivência sem fim com nível de procura policial crescente.',
  },
  {
    id: 'time_attack',
    label: 'TIME ATTACK',
    badge: `${TOTAL_TRACK_COUNT} PISTAS + GHOST`,
    description: `Contrarrelógio limpo nas ${TOTAL_TRACK_COUNT} pistas com Fantasma Holográfico 60 FPS.`,
  },
];

export interface DifficultyOptionMeta {
  id: StandardDifficulty;
  label: string;
  shortLabel: string;
  description: string;
}

export const DIFFICULTY_OPTIONS: readonly DifficultyOptionMeta[] = [
  {
    id: 'easy',
    label: 'NOVATO',
    shortLabel: 'NOVATO',
    description: 'Trânsito mais espaçado, menor consumo e curvas tolerantes.',
  },
  {
    id: 'medium',
    label: 'RUA (NORMAL)',
    shortLabel: 'RUA',
    description: 'Equilíbrio clássico arcade de tráfego, polícia e combustível.',
  },
  {
    id: 'hard',
    label: 'PRO (EXTREMO)',
    shortLabel: 'PRO',
    description: 'Tráfego agressivo, óleo frequente e consumo máximo de gasolina.',
  },
];

/**
 * Computes a 1..10 LED bar rating for Capacidade Nitro from each car's live physics perks.
 */
export function computeCarNitroRating(car: CarMeta): number {
  const durationBonus = Math.round((car.physics.nosDurationMult - 1) * 14);
  const chargeBonus = Math.round((car.physics.nearMissNosMult - 1) * 9);
  const shiftBonus = Math.round((car.physics.shiftSpeedMult - 1) * 3);
  const speedBonus = Math.round((car.physics.nosSpeedBonusKmh ?? 0) / 10);
  const raw =
    7 +
    durationBonus +
    chargeBonus +
    shiftBonus +
    speedBonus -
    (car.id === 'ironclad_4x4' ? 1 : 0);
  return Math.max(5, Math.min(10, raw));
}

export function isStageUnlockedForMode(
  stageId: StageId,
  mode: GameMode,
  unlockedCampaign: StageId,
  unlockedTakedown: StageId
): boolean {
  if (mode === 'endless' || mode === 'time_attack') return true;
  const order = getCampaignOrder(stageId);
  if (mode === 'takedown') return order <= unlockedTakedown;
  return order <= unlockedCampaign;
}

export function getFirstSelectableStage(
  requested: StageId,
  mode: GameMode,
  unlockedCampaign: StageId,
  unlockedTakedown: StageId
): StageId {
  if (isStageUnlockedForMode(requested, mode, unlockedCampaign, unlockedTakedown)) {
    return requested;
  }
  const unlockedRank = mode === 'takedown' ? unlockedTakedown : unlockedCampaign;
  return getStageIdAtCampaignOrder(unlockedRank);
}

export function createEmptyStageRecords(): Record<StageId, number> {
  const records = {} as Record<StageId, number>;
  for (const sid of STAGE_ORDER) {
    records[sid] = 0;
  }
  return records;
}

export function loadStageRecords(): Record<StageId, number> {
  const empty = createEmptyStageRecords();
  try {
    if (typeof window === 'undefined' || !window.localStorage) return empty;
    const raw = window.localStorage.getItem(STAGE_RECORDS_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const sid of STAGE_ORDER) {
      const val = Number(parsed?.[String(sid)] ?? 0);
      if (Number.isFinite(val) && val > 0) {
        empty[sid] = Math.floor(val);
      }
    }
    return empty;
  } catch {
    return empty;
  }
}

export function saveStageRecord(stageId: StageId, score: number): Record<StageId, number> {
  const records = loadStageRecords();
  const nextVal = Math.max(records[stageId] ?? 0, Math.floor(Math.max(0, score)));
  records[stageId] = nextVal;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STAGE_RECORDS_STORAGE_KEY, JSON.stringify(records));
    }
  } catch {
    // Ignore storage quota errors
  }
  return records;
}

export function loadUnlockedCampaignStage(): StageId {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 1;
    const raw = window.localStorage.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 1;
    if (!Number.isFinite(parsed) || parsed < 1) return 1;
    const isV2 = window.localStorage.getItem(CAMPAIGN_UNLOCK_V2_KEY) === '1';
    if (!isV2 && parsed <= 17) {
      const migrated = migrateLegacyUnlockRank(parsed);
      window.localStorage.setItem(CAMPAIGN_UNLOCK_STORAGE_KEY, String(migrated));
      window.localStorage.setItem(CAMPAIGN_UNLOCK_V2_KEY, '1');
      return migrated;
    }
    return Math.max(1, Math.min(STAGE_ORDER.length, parsed)) as StageId;
  } catch {
    return 1;
  }
}

export function saveUnlockedCampaignStage(stageRank: StageId): StageId {
  const current = loadUnlockedCampaignStage();
  const next = Math.max(current, Math.min(STAGE_ORDER.length, Math.max(1, stageRank))) as StageId;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CAMPAIGN_UNLOCK_STORAGE_KEY, String(next));
      window.localStorage.setItem(CAMPAIGN_UNLOCK_V2_KEY, '1');
    }
  } catch {
    // Ignore storage quota errors
  }
  return next;
}
