export type GamePhase =
  | 'title'
  | 'garage'
  | 'playing'
  | 'paused'
  | 'stage_clear'
  | 'victory'
  | 'gameover';

export type GameMode = 'arcade' | 'takedown' | 'endless' | 'time_attack';
export type DifficultySystem = 'gradual' | 'standard';
export type StandardDifficulty = 'easy' | 'medium' | 'hard';

export type BaseCarId =
  | 'apex_gt96'
  | 'torino_turbo'
  | 'vulcan_v6'
  | 'interceptor_rs'
  | 'ironclad_4x4'
  | 'cobra_s200';

export type LegendaryCarId =
  | 'blackbird_v8'
  | 'chrono_85'
  | 'shadow_2000'
  | 'champs_53'
  | 'dominator_rt'
  | 'ecto_59'
  | 'akina_86'
  | 'midnight_devil_z'
  | 'silverstone_f1'
  | 'countach_lp88'
  | 'testa_rossa_89'
  | 'autobahn_konig'
  | 'war_rig_v8'
  | 'cyber_katana'
  | 'havana_cruiser_59'
  | 'siberia_rally_pro'
  | 'enforcer_swat'
  | 'golias_monster'
  | 'phantom_lmp'
  | 'diablo_canyon_gt'
  | 'hyperion_2099'
  | 'golden_apex'
  | 'nemesis_x1'
  | 'omega_prototype'
  | 'apex_tricolor';

export type CarId = BaseCarId | LegendaryCarId;
export type NeonColor = 'green' | 'blue' | 'red' | 'purple' | 'off';

export type StageId =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25;

export type CampaignActId = 1 | 2 | 3 | 4 | 5;
export type TrackType = 'campaign' | 'special';
export type TunnelStyle = 'none' | 'short' | 'long';

export type BonusTrackId = 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'rio_de_janeiro';
export type AnyTrackId = StageId | BonusTrackId;

export interface GameSettings {
  mode: GameMode;
  mirrorMode: boolean;
  difficultySystem: DifficultySystem;
  standardDifficulty: StandardDifficulty;
  carId: CarId;
  vehicleId?: 'torino' | 'vulcan' | 'blackbird' | 'champs' | 'chrono' | 'shadow';
  neonColor: NeonColor;
  takedownStartStage: StageId;
  selectedStage: StageId;
  bonusTrackId: BonusTrackId | null;
  transmission: 'MANUAL' | 'AUTO';
}

export type Gear = 'LO' | 'HI';
export type TransmissionMode = 'MANUAL' | 'AUTO';

export type SkidDirection = -1 | 0 | 1;

export interface InputState {
  left: boolean;
  right: boolean;
  steerAxis?: number; // continuous analog steering (-1.0..+1.0) from touch slide pad
  accelerate: boolean;
  brake: boolean;
  shiftJustPressed: boolean;
  nosJustPressed: boolean;
  autoGas: boolean;
}

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  speedKmh: number;
  rpm: number; // 0..1 normalized tachometer
  gear: Gear;
  transmission: TransmissionMode;
  fuel: number; // 0..100
  nos: number; // 0..100
  nosActive: boolean;
  invulnTimer: number; // seconds remaining
  crashTimer: number; // seconds remaining while exploding
  skidDir: SkidDirection; // -1 sliding left, 1 sliding right, 0 normal
  skidTimer: number; // remaining counter-steer window
  skidRecoveryProgress: number; // accumulates when counter-steering
  pitFishtailTimer?: number; // ~0.72s rear-quarter PIT instability window
  pitFishtailDir?: SkidDirection; // initial angular push direction from PIT contact
  pitFishtailPhase?: number; // oscillation phase for lateral tail-wag fishtail
  steerAngle: number; // -1..1 for sprite tilt
  steerMomentumVx?: number; // lateral weight-transfer velocity in px/s
  driftAngle?: number; // -1..1 rear slip/drift angle requiring subtle counter-steer
  wallGrindTimer?: number; // continuous time spent grinding against guardrails
  wallDamageCooldown?: number; // cooldown between continuous guardrail HP damage ticks
  taPenaltyCooldown?: number; // cooldown between Time Attack time penalties
  scrapeCooldown: number;
  shiftFlameTimer?: number;
  recoilVx?: number;
  recoilTimer?: number;
  hp?: number;
  maxHp?: number;
  trafficDamageIframeTimer?: number;
  policeHitCooldown?: number;
  nitroChainCount?: number;
  repairAuraTimer?: number;
  superRepairGlowTimer?: number;
  jumpTimer?: number;
  z?: number; // vertical jump altitude in px (>0 grants aerial invulnerability)
  vz?: number; // vertical jump velocity in px/s
  airborneRollAngle?: number; // 0..2*PI during Nitro 360° barrel roll stunt flip
  stuntFlipActive?: boolean;
  stuntFlipRewarded?: boolean;
  airborneOverflyAwarded?: boolean;
  isBraking: boolean;
  isDecelerating: boolean;
}

export type HpDegradationStage = 'clean' | 'steam' | 'smoke' | 'fire';

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'smoke' | 'spark' | 'flame' | 'debris' | 'nos';
}

export interface JetEvent {
  active: boolean;
  x: number;
  y: number;
  triggeredThisStage: boolean;
}

/** Compact 10 Hz Time Attack ghost sample: [tempoSec, roadOffsetX, distanceMeters, steerAngle, nitroFlag(0|1)] */
export type GhostSample = [number, number, number, number, number];

export interface TrackGhostRecording {
  trackId: AnyTrackId;
  carId: CarId;
  bestTimeSec: number;
  samples: GhostSample[];
  recordedAt: number;
}

export interface InterpolatedGhostPose {
  roadOffsetX: number;
  distanceMeters: number;
  steerAngle: number;
  nosActive: boolean;
  finished: boolean;
}

export interface CarMasteryStats {
  distanceKm: number;
  wins: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  stageId: StageId;
  bonusTrackId: BonusTrackId | null;
  stageName: string;
  mode: GameMode;
  mirrorMode: boolean;
  difficultySystem: DifficultySystem;
  standardDifficulty: StandardDifficulty;
  carId: CarId;
  neonColor: NeonColor;
  sectorCount: number;
  totalDistanceKm: number;
  playerHp?: number;
  playerMaxHp?: number;
  speedKmh: number;
  rpm: number;
  gear: Gear;
  transmission: TransmissionMode;
  fuel: number;
  nos: number;
  nosActive: boolean;
  score: number;
  highScore: number;
  targetScore?: number;
  targetMet?: boolean;
  progress: number; // 0..1
  skidDir: SkidDirection;
  lowTorqueWarning: boolean;
  lowFuelWarning: boolean;
  narrowRoadActive: boolean;
  isRaining: boolean;
  stageTimeSec: number;
  crashesInStage: number;
  endReason:
    | 'fuel'
    | 'wrecked'
    | 'player_destroyed'
    | 'timeout'
    | 'clear'
    | 'victory'
    | null;
  timeAttackBestSec?: number | null;
  timeAttackDeltaSec?: number | null;
  timeAttackHasGhost?: boolean;
  timeAttackNewRecord?: boolean;
  timeAttackBeatGhost?: boolean;
  bannerText: string | null;
  raceTelemetry?: RaceTelemetry;
  tutorialEnabled?: boolean;
  currentLap?: number;
  totalLaps?: number;
  currentLapTimeSec?: number;
  bestLapTimeSec?: number | null;
  lastLapTimeSec?: number | null;
  rioSectorName?: string;
  roadWidthMeters?: number;
}

export interface RaceTelemetry {
  position: number;
  raceTimeMs: number;
  cleanJumps: number;
  score: number;
}

export const CANVAS_W = 320;
export const CANVAS_H = 480;

export const ROAD_LEFT = 91;
export const ROAD_RIGHT = 229;
export const ROAD_WIDTH = ROAD_RIGHT - ROAD_LEFT; // 138px (3 narrow urban expressway lanes)
export const ROAD_CENTER_X = (ROAD_LEFT + ROAD_RIGHT) / 2; // 160px
export const LANE_COUNT = 3;
export const LANE_WIDTH = ROAD_WIDTH / LANE_COUNT; // 46px

export const PLAYER_WIDTH = 28;
export const PLAYER_HEIGHT = 54;
export const PLAYER_Y = 368;

export const HIGH_SCORE_STORAGE_KEY = 'turbo_road_16_high_score';
export const CAREER_STATS_STORAGE_KEY = 'apex96_stats';
export const TIME_ATTACK_GHOSTS_STORAGE_KEY = 'apex96_ta_ghosts';
export const SAVE_VERSION_STORAGE_KEY = 'apex96_save_version';
export const SAVE_BACKUP_PRE_V3_STORAGE_KEY = 'apex96_save_backup_pre_v3';
export const LEGACY_TRACK_RECORDS_STORAGE_KEY = 'apex96_legacy_track_records_v2';

export type WantedLevel = 0 | 1 | 2 | 3 | 4 | 5;
