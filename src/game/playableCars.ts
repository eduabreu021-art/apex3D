export type PlayableVehicleId =
  | 'torino'
  | 'vulcan'
  | 'blackbird'
  | 'champs'
  | 'chrono'
  | 'shadow';

export interface PlayableVehicleStats {
  speed: number; // 1..10 (Velocidade)
  accel: number; // 1..10 (Aceleração)
  handling: number; // 1..10 (Curva)
  armor: number; // 1..10 (Blindagem)
}

export interface PlayableVehiclePhysicsModifiers {
  topSpeedDeltaKmh: number;
  accelMult: number;
  steerAgilityMult: number;
  skidRecoveryMult: number;
  curveDriftDelta: number;
  gripStatDelta: number;
  nosSpeedBonusKmh: number;
  armorPenaltyScale: number; // < 1 reduces incoming collision damage
  maxHpMult: number;
  takedownDamageMult: number; // > 1 deals heavier ramming impact damage
  impactWeightMult: number;
}

export interface PlayableVehicleSpec {
  id: PlayableVehicleId;
  name: string;
  category: string;
  tagline: string;
  unlocked: boolean;
  targetLength: number;
  accentColor: string;
  paintHex: string;
  stats: PlayableVehicleStats;
  physics: PlayableVehiclePhysicsModifiers;
}

export const PLAYABLE_VEHICLE_STORAGE_KEY = 'apex96_playable_vehicle_v2';

export const PLAYABLE_VEHICLES: readonly PlayableVehicleSpec[] = [
  {
    id: 'torino',
    name: 'TORINO TURBO',
    category: 'Hot Hatch Retrô',
    tagline: 'Ágil e Equilibrado',
    unlocked: true,
    targetLength: 4.12,
    accentColor: '#facc15',
    paintHex: '#facc15',
    stats: {
      speed: 7,
      accel: 8,
      handling: 8,
      armor: 6,
    },
    physics: {
      topSpeedDeltaKmh: 0,
      accelMult: 1.06,
      steerAgilityMult: 1.08,
      skidRecoveryMult: 1.12,
      curveDriftDelta: -0.05,
      gripStatDelta: 0.7,
      nosSpeedBonusKmh: 0,
      armorPenaltyScale: 1.02,
      maxHpMult: 0.96,
      takedownDamageMult: 0.98,
      impactWeightMult: 0.96,
    },
  },
  {
    id: 'blackbird',
    name: 'BLUEBIRD V8',
    category: 'Muscle Car V8',
    tagline: 'Força Bruta e Blindagem',
    unlocked: true,
    targetLength: 4.46,
    accentColor: '#14b8f5',
    paintHex: '#14b8f5',
    stats: {
      speed: 9,
      accel: 9,
      handling: 5,
      armor: 9,
    },
    physics: {
      topSpeedDeltaKmh: 36,
      accelMult: 1.15,
      steerAgilityMult: 0.84,
      skidRecoveryMult: 0.82,
      curveDriftDelta: 0.16,
      gripStatDelta: -1.8,
      nosSpeedBonusKmh: 4,
      armorPenaltyScale: 0.68,
      maxHpMult: 1.3,
      takedownDamageMult: 1.32,
      impactWeightMult: 1.28,
    },
  },
  {
    id: 'champs',
    name: 'CHAMPS-53',
    category: 'Clássico Compacto',
    tagline: 'Colado nas Curvas',
    unlocked: true,
    targetLength: 3.92,
    accentColor: '#e2e8f0',
    paintHex: '#f1f5f9',
    stats: {
      speed: 6,
      accel: 7,
      handling: 10,
      armor: 6,
    },
    physics: {
      topSpeedDeltaKmh: -16,
      accelMult: 1.0,
      steerAgilityMult: 1.28,
      skidRecoveryMult: 1.36,
      curveDriftDelta: -0.22,
      gripStatDelta: 2.6,
      nosSpeedBonusKmh: 0,
      armorPenaltyScale: 1.02,
      maxHpMult: 0.96,
      takedownDamageMult: 0.95,
      impactWeightMult: 0.94,
    },
  },
  {
    id: 'chrono',
    name: 'F40 COMPETIZIONE',
    category: 'Supercarro Biturbo',
    tagline: 'Ícone V8 Competizione',
    unlocked: true,
    targetLength: 4.36,
    accentColor: '#0f172a',
    paintHex: '#e61c24',
    stats: {
      speed: 9,
      accel: 9,
      handling: 9,
      armor: 6,
    },
    physics: {
      topSpeedDeltaKmh: 20,
      accelMult: 1.07,
      steerAgilityMult: 1.09,
      skidRecoveryMult: 1.12,
      curveDriftDelta: -0.06,
      gripStatDelta: 0.8,
      nosSpeedBonusKmh: 2,
      armorPenaltyScale: 0.82,
      maxHpMult: 1.16,
      takedownDamageMult: 1.15,
      impactWeightMult: 1.14,
    },
  },
  {
    id: 'shadow',
    name: 'LEMANS 64',
    category: 'Supercarro Cupê',
    tagline: 'Velocidade Máxima',
    unlocked: true,
    targetLength: 4.36,
    accentColor: '#dc2626',
    paintHex: '#cbd5e1',
    stats: {
      speed: 10,
      accel: 9,
      handling: 9,
      armor: 6,
    },
    physics: {
      topSpeedDeltaKmh: 54,
      accelMult: 1.16,
      steerAgilityMult: 1.18,
      skidRecoveryMult: 1.22,
      curveDriftDelta: -0.12,
      gripStatDelta: 1.6,
      nosSpeedBonusKmh: 6,
      armorPenaltyScale: 1.04,
      maxHpMult: 0.96,
      takedownDamageMult: 1.02,
      impactWeightMult: 0.96,
    },
  },
  {
    id: 'vulcan',
    name: 'VULCAN V6',
    category: 'Supercarro Biturbo',
    tagline: 'Estabilidade em Alta',
    unlocked: true,
    targetLength: 4.34,
    accentColor: '#d4af37',
    paintHex: '#0d5c3e',
    stats: {
      speed: 8,
      accel: 7,
      handling: 7,
      armor: 7,
    },
    physics: {
      topSpeedDeltaKmh: 18,
      accelMult: 0.99,
      steerAgilityMult: 0.98,
      skidRecoveryMult: 0.98,
      curveDriftDelta: 0.02,
      gripStatDelta: -0.1,
      nosSpeedBonusKmh: 0,
      armorPenaltyScale: 0.92,
      maxHpMult: 1.06,
      takedownDamageMult: 1.06,
      impactWeightMult: 1.06,
    },
  },
] as const;

export const PLAYABLE_VEHICLE_BY_ID: Record<PlayableVehicleId, PlayableVehicleSpec> = {
  torino: PLAYABLE_VEHICLES[0],
  blackbird: PLAYABLE_VEHICLES[1],
  champs: PLAYABLE_VEHICLES[2],
  chrono: PLAYABLE_VEHICLES[3],
  shadow: PLAYABLE_VEHICLES[4],
  vulcan: PLAYABLE_VEHICLES[5],
};

export function isValidPlayableVehicleId(value: unknown): value is PlayableVehicleId {
  return (
    value === 'torino' ||
    value === 'vulcan' ||
    value === 'blackbird' ||
    value === 'champs' ||
    value === 'chrono' ||
    value === 'shadow'
  );
}

export function getPlayableVehicle(id: PlayableVehicleId | undefined | null): PlayableVehicleSpec {
  if (id && isValidPlayableVehicleId(id)) {
    return PLAYABLE_VEHICLE_BY_ID[id];
  }
  return PLAYABLE_VEHICLE_BY_ID.torino;
}

export function cyclePlayableVehicleId(
  current: PlayableVehicleId,
  direction: -1 | 1
): PlayableVehicleId {
  const idx = PLAYABLE_VEHICLES.findIndex((v) => v.id === current);
  const safeIdx = idx >= 0 ? idx : 0;
  const nextIdx = (safeIdx + direction + PLAYABLE_VEHICLES.length) % PLAYABLE_VEHICLES.length;
  return PLAYABLE_VEHICLES[nextIdx].id;
}

export function loadSavedPlayableVehicleId(): PlayableVehicleId {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'torino';
    const raw = window.localStorage.getItem(PLAYABLE_VEHICLE_STORAGE_KEY);
    return isValidPlayableVehicleId(raw) ? raw : 'torino';
  } catch {
    return 'torino';
  }
}

export function savePlayableVehicleId(id: PlayableVehicleId): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PLAYABLE_VEHICLE_STORAGE_KEY, id);
  } catch {
    // Ignore storage quota errors
  }
}
