export const GEAR_LO_MAX_KMH = 195;
export const GEAR_HI_MAX_KMH = 260;
export const GEAR_HI_NOS_MAX_KMH = 305;
export const GEAR_HI_LUG_THRESHOLD_KMH = 135;
export const BRIDGE_JET_SPEED_KMH = 245;
export const BRIDGE_JET_BONUS_POINTS = 3000;
export const FUEL_CAR_BONUS_POINTS = 1000;
export const FUEL_CAR_BONUS_PERCENT = 25;
export const FUEL_CAN_BONUS_POINTS = 500;
export const FUEL_CAN_BONUS_PERCENT = 25;
export const LOW_FUEL_THRESHOLD_PERCENT = 30;
export const LOW_FUEL_GUARANTEED_INTERVAL_SEC = 6;
export const MAX_ACTIVE_POLICE_ON_SCREEN = 3;
export const CONE_HITBOX_SCALE = 0.6;
export const CRASH_FUEL_PENALTY_PERCENT = 10;
export const NOS_NEAR_MISS_CHARGE = 25;
export const NOS_NEAR_MISS_POINTS = 250;
export const NOS_MIN_ACTIVATION = 25;
export const NOS_DRAIN_PER_SEC = 28;
export const POLICE_PURSUIT_SPEED_THRESHOLD_KMH = 215;
export const BLUE_CAR_SIGNAL_DURATION_SEC = 0.45;
export const BLUE_CAR_LANE_GLIDE_DURATION_SEC = 0.55;
export const BLUE_CAR_UPPER_THIRD_Y = 165;
export const TRUCK_OVERTAKE_RATIO = 0.35;
export const TRUCK_SIGNAL_DURATION_SEC = 0.75;
export const TRUCK_LANE_GLIDE_DURATION_SEC = 1.1;
export const RIVAL_HEADSTART_METERS = 38;
export const RIVAL_DOOR_BANG_COOLDOWN_SEC = 1.3;
export const RIVAL_DOOR_BANG_RANGE_Y_PX = 35;
export const RIVAL_RECOVERY_NOS_GAP_METERS = -5;
export const RIVAL_TAKEDOWN_BONUS_POINTS = 5000;
export const FINISH_LINE_VICTORY_BONUS_POINTS = 3000;
export const PLAYER_TAKEDOWN_MAX_HP = 200;
export const PLAYER_MAX_HP = 200;
export const LOW_HP_WARNING_THRESHOLD = 50;
export const REPAIR_SPAWN_HP_THRESHOLD = 185;
export const REPAIR_HEAL_HP = 45;
export const REPAIR_SPAWN_INTERVAL_METERS = 1100;
export const SUPER_REPAIR_SPAWN_HP_THRESHOLD = 80;
export const SUPER_REPAIR_HEAL_HP = 90;
export const SUPER_REPAIR_MAX_PER_RACE = 2;
export const SUPER_REPAIR_INVULN_SEC = 2.0;
export const SUPER_REPAIR_MIN_SPACING_METERS = 420;
export const REPAIR_MAGNET_MARGIN_PX = 14;
export const SECTOR_PORTAL_HEAL_HP = 30;
export const NEMESIS_KO_HEAL_HP = 75;
export const AGGRESSION_SPECIAL_HEAL_HP = 12;
export const NITRO_CHAIN_HEAL_HP = 6;
export const TRAFFIC_DAMAGE_IFRAMES_SEC = 0.6;
export const POLICE_PLAYER_HIT_COOLDOWN_SEC = 0.9;
export const NEMESIS_PLAYER_HIT_COOLDOWN_SEC = 1.1;
export const DAMAGE_CIV_SIDE = 7;
export const DAMAGE_CIV_REAR = 15;
export const DAMAGE_TRUCK_SIDE = 16;
export const DAMAGE_TRUCK_REAR = 35;
export const DAMAGE_RIVAL_CLASH = 10;
export const DAMAGE_POLICE_RAM = 16;
export const DAMAGE_NEMESIS_STRIKE = 28;
export const WORLD_SCROLL_PX_PER_KMH = 1.75;
export const RIVAL_PX_PER_METER = 2.6 * (WORLD_SCROLL_PX_PER_KMH / 2.35);
export const DISTANCE_METERS_PER_KMH_FACTOR = 0.8;
export const DISTANCE_PACE_TIME_RATIO = 1.15 / DISTANCE_METERS_PER_KMH_FACTOR;

export const ROAD_PATTERN_PERIOD = 192;

export const NEMESIS_MIN_SPEED_KMH = 230;
export const NEMESIS_STREAK_SECONDS = 25;
export const NEMESIS_MIN_FUEL_PERCENT = 20;
export const NEMESIS_WARNING_SECONDS = 2.0;
export const NEMESIS_DUEL_SECONDS = 16.0;
export const NEMESIS_BONUS_POINTS = 5000;
export const NEMESIS_MAX_HP = 380;
export const NEMESIS_SAFE_SPAWN_CLEARANCE_PX = 220;
export const NEMESIS_SIDE_RAM_INTERVAL_SEC = 2.5;
export const NEMESIS_SIDE_RAM_TELEGRAPH_SEC = 0.45;
export const NEMESIS_SIDE_RAM_LUNGE_SEC = 0.32;
export const NEMESIS_WALL_SLAM_DAMAGE = 115;

export const TRAFFIC_CHECK_SPEED_RETENTION = 0.92; // -8% speed
export const TRAFFIC_CHECK_POINTS = 400;
export const PIT_MANEUVER_POINTS = 500;
export const DOOR_GRIND_RANGE_Y_PX = 30;
export const DOOR_GRIND_SPARK_INTERVAL_SEC = 0.055;
export const HITSTOP_HEAVY_SEC = 0.045;
export const RIVAL_REVENGE_DURATION_SEC = 5.0;
export const TAKEDOWN_NITRO_BONUS = 50;
export const TAKEDOWN_SPECIAL_BONUS_POINTS = 1000;

// Campaign Mode Rebalance (arcade mode only; Takedown & Endless remain untouched)
export const CAMPAIGN_DISTANCE_MULT = 1.35;
export const CAMPAIGN_SECTOR_TARGET_QUOTAS = {
  // ATO I (★2): 18.000
  1: 18000,
  2: 18000,
  3: 18000,
  4: 18000,
  5: 18000,
  // ATO II (★3): 22.000
  6: 22000,
  7: 22000,
  8: 22000,
  9: 22000,
  10: 22000,
  // ATO III (★3–★4): 27.000
  11: 27000,
  12: 27000,
  13: 27000,
  14: 27000,
  15: 27000,
  // ATO IV (★4): 33.000
  16: 33000,
  17: 33000,
  18: 33000,
  19: 33000,
  20: 33000,
  // ATO V (★5): 40.000
  21: 40000,
  22: 40000,
  23: 40000,
  24: 40000,
  25: 40000,
} as const;
export const CAMPAIGN_SPECIAL_HEAL_HP = 5;
export const CAMPAIGN_NEMESIS_KO_HEAL_HP = 30;
export const CAMPAIGN_REPAIR_HEAL_HP = 30;
export const CAMPAIGN_REPAIR_SPAWN_INTERVAL_METERS = 2200;
export const CAMPAIGN_REPAIR_SPAWN_HP_THRESHOLD = 130; // < 65% of 200 HP
export const CAMPAIGN_NEMESIS_DUEL_SECONDS = 35.0;
export const CAMPAIGN_NEMESIS_STRIKE_DAMAGE = 34;
export const CAMPAIGN_NEMESIS_SCORE_STEAL = 500;

// Regional Traffic, Motorcycles & Explosive Tankers
export const MOTO_TAKEDOWN_POINTS = 600;
export const TANKER_BLAST_RADIUS_PX = 115;
export const TANKER_DETONATION_POINTS = 1000;
export const TANKER_CHAIN_KILL_POINTS = 500;
export const TANKER_STRONG_IMPACT_KMH = 195;

// Arcade Checkpoint Portals (+15s) & Destructible Roadside
export const CHECKPOINT_TIME_BONUS_SEC = 15;
export const CHECKPOINT_INITIAL_TIME_SEC = 36;
export const CHECKPOINT_MAX_TIME_SEC = 65;
export const CHECKPOINT_INTERVAL_METERS = 1850;
export const CHECKPOINT_PASS_BONUS_POINTS = 500;
export const ROADSIDE_SIGN_POINTS = 100;
export const ROADSIDE_BARREL_POINTS = 120;
export const ROADSIDE_HYDRANT_POINTS = 150;

// Progressive Combative Police (1★..5★), Spike Strips & 5★ EMP Helicopter
export const SPIKE_STRIP_PUNCTURE_SEC = 3.0;
export const SPIKE_STRIP_GRIP_MULT = 0.58;
export const SPIKE_STRIP_SPEED_CAP_MULT = 0.88;
export const ROADBLOCK_BARRICADE_DAMAGE = 12;
export const POLICE_STANDARD_MAX_HP = 145; // 1★–2★ Standard Cruiser (3 firm lateral hits or 2 Nitro + wall)
export const POLICE_INTERCEPTOR_MAX_HP = 195; // 3★–4★ Elite Interceptor (heavier shoves & sustained duel)
export const POLICE_SWAT_MAX_HP = 260; // 4★–5★ Armored SWAT SUV (4–5 strong hits or truck/roadblock slam)
export const SWAT_TRUCK_MAX_HP = POLICE_SWAT_MAX_HP;
export const POLICE_NITRO_DAMAGE_MULT = 1.45; // +45% impact damage with Nitro active (no insta-kill)
export const VEHICLE_PAIR_HIT_COOLDOWN_SEC = 0.3; // 0.30s same-pair cooldown prevents single-scrape multi-hits
export const POLICE_WALL_SLAM_DAMAGE = 80;
export const POLICE_TRAFFIC_SLAM_DAMAGE = 75;
export const POLICE_TRUCK_SLAM_DAMAGE = 140;
export const POLICE_STANDARD_MASS = 1.0;
export const POLICE_INTERCEPTOR_MASS = 1.25;
export const POLICE_SWAT_MASS = 1.65;
export const RIVAL_BOSS_MASS = 1.15;
export const NEMESIS_BOSS_MASS = 1.45;
export const PLAYER_PIT_FISHTAIL_DURATION_SEC = 0.72; // ~0.7s rear-quarter PIT tail-wag instability window
export const PLAYER_PIT_FISHTAIL_FREQ_RAD = 20;
export const INTERCEPTOR_SPEED_BONUS_KMH = 38;
export const EMP_HELI_COOLDOWN_SEC = 9.0;
export const EMP_HELI_WARNING_SEC = 2.0;
export const EMP_HELI_RADIUS_PX = 46;
export const EMP_FAILURE_DURATION_SEC = 3.5;
export const EMP_SPEED_CAP_MULT = 0.6;

// Jump Ramps, Aerial Invulnerability & 360° Nitro Stunt Flip
export const JUMP_RAMP_MIN_SPEED_KMH = 145;
export const JUMP_RAMP_LAUNCH_VZ = 142;
export const JUMP_RAMP_GRAVITY = 300;
export const JUMP_RAMP_PEAK_Z = (JUMP_RAMP_LAUNCH_VZ * JUMP_RAMP_LAUNCH_VZ) / (2 * JUMP_RAMP_GRAVITY);
export const JUMP_RAMP_MAX_SCALE_BONUS = 0.35; // Up to +35% scale (1.35x)
export const JUMP_RAMP_BASE_POINTS = 350;
export const JUMP_RAMP_OVERFLY_POINTS = 200;
export const STUNT_FLIP_BONUS_POINTS = 1500;
export const STUNT_FLIP_NOS_BONUS = 20;

// Boss Visual Profiles (16-Bit Neo Geo Rivals & Nemesis — visual metadata only)
export type BossBodyArchetype = 'gt_widebody' | 'muscle_boss' | 'supercar_boss' | 'hyper_proto';
export type BossLiveryStyle = 'carbon_hood' | 'dual_stripes' | 'center_viper' | 'chevron_gt';

export interface RivalBossVisualProfile {
  title: string;
  drivingStyle: string;
  bodyStyle: BossBodyArchetype;
  livery: BossLiveryStyle;
  underglowColor: string;
}

export const RIVAL_BOSS_VISUAL_PROFILES: Record<number, RivalBossVisualProfile> = {
  1: {
    title: 'O DRIFTER DE OCEAN DRIVE',
    drivingStyle: 'DRIFT AGRESSIVO',
    bodyStyle: 'gt_widebody',
    livery: 'carbon_hood',
    underglowColor: '#f59e0b',
  },
  2: {
    title: 'RELÂMPAGO CARIOCA',
    drivingStyle: 'CORTE LATERAL',
    bodyStyle: 'gt_widebody',
    livery: 'dual_stripes',
    underglowColor: '#fb923c',
  },
  3: {
    title: 'PÉROLA DE TÓQUIO',
    drivingStyle: 'TRAÇADO CIRÚRGICO',
    bodyStyle: 'gt_widebody',
    livery: 'center_viper',
    underglowColor: '#facc15',
  },
  4: {
    title: 'FÚRIA V8 DA ROTA 66',
    drivingStyle: 'IMPACTO BRUTO',
    bodyStyle: 'muscle_boss',
    livery: 'dual_stripes',
    underglowColor: '#f97316',
  },
  5: {
    title: 'RAINHA DO OURO',
    drivingStyle: 'NITRO EXPLOSIVO',
    bodyStyle: 'supercar_boss',
    livery: 'carbon_hood',
    underglowColor: '#facc15',
  },
  6: {
    title: 'BARÃO DA RIVIERA',
    drivingStyle: 'PRESSÃO EM ALTA',
    bodyStyle: 'supercar_boss',
    livery: 'chevron_gt',
    underglowColor: '#f59e0b',
  },
  7: {
    title: 'SOMBRA DE LONDRES',
    drivingStyle: 'EMBOSCADA NOTURNA',
    bodyStyle: 'gt_widebody',
    livery: 'carbon_hood',
    underglowColor: '#fb923c',
  },
  8: {
    title: 'SENHOR DA AUTOBAHN',
    drivingStyle: 'BLOQUEIO DE AÇO',
    bodyStyle: 'supercar_boss',
    livery: 'center_viper',
    underglowColor: '#f97316',
  },
  9: {
    title: 'PREDADOR NOTURNO',
    drivingStyle: 'ATAQUE LATERAL',
    bodyStyle: 'muscle_boss',
    livery: 'carbon_hood',
    underglowColor: '#f59e0b',
  },
  10: {
    title: 'FANTASMA DE AKINA',
    drivingStyle: 'DRIFT DE PRECISÃO',
    bodyStyle: 'gt_widebody',
    livery: 'carbon_hood',
    underglowColor: '#facc15',
  },
  11: {
    title: 'DEMÔNIO DA WANGAN',
    drivingStyle: 'VELOCIDADE EXTREMA',
    bodyStyle: 'gt_widebody',
    livery: 'dual_stripes',
    underglowColor: '#fb923c',
  },
  12: {
    title: 'DRAGÃO DE KOWLOON',
    drivingStyle: 'SLALOM IMPLACÁVEL',
    bodyStyle: 'supercar_boss',
    livery: 'chevron_gt',
    underglowColor: '#f59e0b',
  },
  13: {
    title: 'VALQUÍRIA CYBER',
    drivingStyle: 'TURBO CONSTANTE',
    bodyStyle: 'hyper_proto',
    livery: 'center_viper',
    underglowColor: '#fb923c',
  },
  14: {
    title: 'ÁS DO PACÍFICO',
    drivingStyle: 'DUELO PORTA A PORTA',
    bodyStyle: 'supercar_boss',
    livery: 'dual_stripes',
    underglowColor: '#facc15',
  },
  15: {
    title: 'TEMPESTADE BOREAL',
    drivingStyle: 'TRAÇÃO IMPLACÁVEL',
    bodyStyle: 'gt_widebody',
    livery: 'chevron_gt',
    underglowColor: '#f59e0b',
  },
  16: {
    title: 'TITÃ DO DESERTO',
    drivingStyle: 'DEMOLIÇÃO TOTAL',
    bodyStyle: 'muscle_boss',
    livery: 'carbon_hood',
    underglowColor: '#f97316',
  },
  17: {
    title: 'IMPERADOR DO ASFALTO',
    drivingStyle: 'MAESTRIA SUPREMA',
    bodyStyle: 'hyper_proto',
    livery: 'carbon_hood',
    underglowColor: '#facc15',
  },
  18: {
    title: 'VELOCISTA DA BARRA',
    drivingStyle: 'LINHA DE ORLA',
    bodyStyle: 'gt_widebody',
    livery: 'dual_stripes',
    underglowColor: '#22d3ee',
  },
  19: {
    title: 'RELÂMPAGO DE BAJA',
    drivingStyle: 'VELOCIDADE DE FRONTEIRA',
    bodyStyle: 'muscle_boss',
    livery: 'chevron_gt',
    underglowColor: '#f97316',
  },
  20: {
    title: 'FANTASMA DOS ARCOS',
    drivingStyle: 'PRESSÃO NO TRÂNSITO',
    bodyStyle: 'gt_widebody',
    livery: 'center_viper',
    underglowColor: '#34d399',
  },
  21: {
    title: 'LADEIRA DE OURO',
    drivingStyle: 'DRIFT NA SERRA',
    bodyStyle: 'gt_widebody',
    livery: 'carbon_hood',
    underglowColor: '#facc15',
  },
  22: {
    title: 'SENHOR DO STELVIO',
    drivingStyle: 'CURVAS DE PRECISÃO',
    bodyStyle: 'supercar_boss',
    livery: 'chevron_gt',
    underglowColor: '#38bdf8',
  },
  23: {
    title: 'COMANDANTE REDLINE',
    drivingStyle: 'FORÇA DE BLOQUEIO',
    bodyStyle: 'muscle_boss',
    livery: 'dual_stripes',
    underglowColor: '#ef4444',
  },
  24: {
    title: 'VETOR SUBTERRÂNEO',
    drivingStyle: 'HIPERVELOCIDADE',
    bodyStyle: 'hyper_proto',
    livery: 'center_viper',
    underglowColor: '#22d3ee',
  },
  25: {
    title: 'ESPECTRO DA SHUTO',
    drivingStyle: 'CAÇA NOTURNA 5★',
    bodyStyle: 'hyper_proto',
    livery: 'carbon_hood',
    underglowColor: '#ec4899',
  },
};

export const NEMESIS_VISUAL_PROFILE = {
  title: 'CAÇADOR BLINDADO CLASSE-S',
  drivingStyle: 'SIDE-RAM BRUTAL',
} as const;

