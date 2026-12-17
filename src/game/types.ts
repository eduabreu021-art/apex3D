export type GamePhase =
  | 'title'
  | 'garage'
  | 'playing'
  | 'paused'
  | 'stage_clear'
  | 'victory'
  | 'gameover';

export type MenuStep = 'title' | 'mode' | 'garage' | 'track';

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

export type EnemyKind = 'yellow' | 'blue' | 'truck' | 'fuel_car' | 'police';
export type TrafficCarKind = EnemyKind;
export type HazardKind =
  | 'oil'
  | 'cone'
  | 'fuel_can'
  | 'repair'
  | 'super_repair'
  | 'jump_ramp'
  | 'spike_strip'
  | 'roadblock'
  | 'roadside_sign'
  | 'roadside_barrel'
  | 'roadside_hydrant';

export type TrafficVariant =
  // 5 Regional Taxis
  | 'taxi_rio'
  | 'taxi_miami'
  | 'taxi_london'
  | 'taxi_tokyo'
  | 'taxi_ny'
  // 5 Heavy Commercial & Transit
  | 'bus_articulated'
  | 'bus_doubledecker'
  | 'box_truck'
  | 'delivery_van'
  | 'tanker_explosive'
  // 2 Emergency & Utility
  | 'ambulance'
  | 'pickup_work'
  // 10 Everyday Civilians
  | 'compact_red'
  | 'compact_mint'
  | 'compact_silver'
  | 'sedan_white'
  | 'sedan_teal'
  | 'sedan_burgundy'
  | 'sedan_champagne'
  | 'pickup_rust'
  | 'pickup_blue'
  | 'suv_black'
  // 3 Rare Fictional Classics & Regional Cameos
  | 'classic_59_pink'
  | 'classic_70_gold'
  | 'kei_van'
  // 3 Agile Traffic Motorcycles
  | 'moto_sport'
  | 'moto_cruiser'
  | 'moto_courier';

export type PoliceTier = 1 | 2 | 3 | 4;

export type SkidDirection = -1 | 0 | 1;

export type SlipstreamState = 'INACTIVE' | 'CHARGING' | 'READY' | 'RELEASED';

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
  oilSlipTimer?: number;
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
  tirePunctureTimer?: number; // 3.0s grip reduction from 3★ spike strips
  empTimer?: number; // 3.5s electrical failure from 5★ helicopter EMP
  bustedTimer?: number; // 0..2.5s continuous low-speed police pin/box-in capture timer
  isBraking: boolean;
  isDecelerating: boolean;
}

export interface TrafficCar {
  id: number;
  kind: EnemyKind;
  x: number;
  roadOffsetX: number;
  y: number;
  width: number;
  height: number;
  lane: number;
  targetLane: number;
  speedKmh: number;
  signalDir: -1 | 0 | 1;
  signalTimer: number;
  changingLane: boolean;
  hasChangedLane: boolean;
  nearMissed: boolean;
  pursuitActive: boolean;
  flashPhase: number;
  isBraking?: boolean;
  lateralVx?: number;
  spinTimer?: number;
  spinDir?: SkidDirection;
  spinAngle?: number;
  pinballLaunched?: boolean;
  shovedByPlayerTimer?: number;
  playerPinballTimer?: number;
  wrecked?: boolean;
  crashTimer?: number;
  hp?: number;
  maxHp?: number;
  hitCooldown?: number;
  hitFlashTimer?: number;
  reactionTimer?: number;
  trackedPlayerX?: number;
  heavyOvertakeEligible?: boolean;
  laneChangeDuration?: number;
  variant?: TrafficVariant | (string & {});
  baseSpeedKmh?: number;
  shoveTimer?: number;
  isOversizedTruck?: boolean;
  policeTier?: PoliceTier;
  isMotorcycle?: boolean;
  isTanker?: boolean;
  isArticulatedBus?: boolean;
  hasSiren?: boolean;
  motoWeaveTimer?: number;
  motoWeaveDir?: -1 | 1;
  swatSide?: -1 | 1;
  interceptorPhase?: 'chase' | 'cutoff';
  pitLungeCooldown?: number;
  reactedToPlayerApproach?: boolean;
  durabilityCalibrated?: boolean;
  combatMass?: number;
  pendingTrueHp?: number;
  isStreetRacer?: boolean;
  damageSeed?: number;
  isRoadblockCruiser?: boolean;
  roadblockAngle?: number;
  roadblockGroupId?: number;
  retreating?: boolean;
  laneChangeCooldown?: number;
  archetype?: BehaviorArchetype;
  archetypeIntensity?: number; // 0.0 a 1.0
  archetypeTimer?: number;
  archetypeActiveMode?: RivalArchetypeActiveMode;
}

export type BehaviorArchetype =
  | 'NERVOSO'
  | 'TEIMOSO'
  | 'SURPRESA'
  | 'PATRULHA'
  | 'INTERCEPTADORA'
  | 'MOTO_FLANQUEADORA'
  | 'AGRESSIVO'
  | 'TECNICO'
  | 'IMPREVISIVEL'
  | 'KAITO';

export type RivalArchetypeActiveMode = 'AGRESSIVO' | 'TECNICO';

export interface NpcArchetypeFields {
  archetype?: BehaviorArchetype;
  archetypeIntensity?: number;
  archetypeTimer?: number;
  archetypeActiveMode?: RivalArchetypeActiveMode;
  nitroTimer?: number;
  nitroCooldown?: number;
  isUsingNitro?: boolean;
}

export type TakedownFlavor = 'wall' | 'traffic' | 'pit' | 'revenge';
export type HpDegradationStage = 'clean' | 'steam' | 'smoke' | 'fire';

export interface RivalState {
  stageId: StageId;
  name: string;
  hp: number;
  maxHp: number;
  distanceMeters: number;
  roadOffsetX: number;
  targetOffsetX: number;
  x: number;
  y: number;
  width: number;
  height: number;
  speedKmh: number;
  steerAngle: number;
  nosActive: boolean;
  nosTimer: number;
  nosCooldown: number;
  nosReactionTimer?: number;
  recoveryNosActive?: boolean;
  retreatingToDuelZone?: boolean;
  trafficSlowTimer?: number;
  trafficCooldown?: number;
  yieldBehindTraffic?: boolean;
  signalDir?: -1 | 0 | 1;
  hitFlashTimer: number;
  hitCooldown: number;
  shoveCooldown: number;
  doorBangCooldown?: number;
  doorBangLungeTimer?: number;
  overtakeSide?: -1 | 1;
  playerInterventionTimer?: number;
  comboCooldown?: number;
  revengeTimer?: number;
  revengeShuntActive?: boolean;
  spinTimer?: number;
  spinDir?: SkidDirection;
  spinAngle?: number;
  hitPlayerRecentlyTimer?: number;
  lastTakedownCause?: TakedownFlavor;
  aiTimer: number;
  destroyed: boolean;
  isNeutralized?: boolean;
  lateralVx?: number;
  reactionTimer?: number;
  trackedPlayerX?: number;
  archetype?: BehaviorArchetype;
  archetypeIntensity?: number; // 0.0 a 1.0
  archetypeTimer?: number;
  archetypeActiveMode?: RivalArchetypeActiveMode;
  nitroTimer?: number;
  nitroCooldown?: number;
  isUsingNitro?: boolean;
}

export interface RoadHazard {
  id: number;
  kind: HazardKind;
  x: number;
  roadOffsetX: number;
  y: number;
  width: number;
  height: number;
  active?: boolean;
  triggered: boolean;
  tossed?: boolean;
  vx?: number;
  vy?: number;
  spinAngle?: number;
}

export interface SkidMark {
  roadOffsetX: number;
  y: number;
  alpha: number;
}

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

export interface FlyingDebris {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  angle: number;
  spin: number;
  kind: 'bumper' | 'hood' | 'tire' | 'shard';
  color: string;
  life: number;
  maxLife: number;
}

export interface FloatingText {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface JetEvent {
  active: boolean;
  x: number;
  y: number;
  triggeredThisStage: boolean;
}

export interface EmpHelicopterState {
  active: boolean;
  x: number;
  y: number;
  rotorAngle: number;
  empCooldown: number; // 9.0s fair cycle between EMP attacks
  warningTimer: number; // 2.0s pulsing blue ALERTA EMP countdown on asphalt
  targetX: number;
  targetY: number;
  targetRoadOffsetX: number;
  dischargeFlashTimer: number;
  beepTick: number;
  retreating?: boolean;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
  innerColor: string;
}

export type NemesisPhase = 'idle' | 'warning' | 'duel' | 'exiting' | 'done';

export interface NemesisState {
  phase: NemesisPhase;
  triggeredThisStage: boolean;
  streakSeconds: number;
  timer: number;
  x: number;
  roadOffsetX: number;
  y: number;
  vx: number;
  vy?: number;
  hp?: number;
  maxHp?: number;
  isNeutralized?: boolean;
  hitCooldown?: number;
  playerHitCooldown?: number;
  steerAngle: number;
  shoveCooldown: number;
  bumpFlashTimer: number;
  entrySide: -1 | 1;
  sideRamCooldown?: number;
  sideRamTelegraphTimer?: number;
  sideRamLungeTimer?: number;
  sideRamDir?: -1 | 1;
  hitPlayerRecentlyTimer?: number;
  lastTakedownCause?: TakedownFlavor;
  bossName?: string;
  bossCarId?: CarId;
  archetype?: BehaviorArchetype;
  archetypeIntensity?: number; // 0.0 a 1.0
  archetypeTimer?: number;
  archetypeActiveMode?: RivalArchetypeActiveMode;
  nitroTimer?: number;
  nitroCooldown?: number;
  isUsingNitro?: boolean;
}

export interface RivalHudInfo {
  name: string;
  hp: number;
  maxHp: number;
  gapMeters: number; // positive = rival is ahead
  progress: number; // 0..1 rival's track progress
}

export interface NemesisHudInfo {
  name: string;
  hp: number;
  maxHp: number;
  isBonusBoss?: boolean;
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
  takedowns: number;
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
  wantedLevel: number; // 1..5 in endless chase
  unlockedTakedownStage: StageId;
  unlockedCampaignStage: StageId;
  stageRecords: Record<StageId, number>;
  rival: RivalHudInfo | null;
  nemesisHud?: NemesisHudInfo | null;
  hudStaticActive?: boolean;
  playerHp?: number;
  playerMaxHp?: number;
  takedownVictoryKind?: 'ko' | 'finish' | null;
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
  policePursuitActive: boolean;
  evadingActive?: boolean;
  evadeProgress?: number;
  evadeRespiteSec?: number;
  narrowRoadActive: boolean;
  isRaining: boolean;
  stageTimeSec: number;
  crashesInStage: number;
  policeNeutralizedCount: number;
  endReason:
    | 'fuel'
    | 'wrecked'
    | 'rival_escaped'
    | 'player_destroyed'
    | 'target_missed'
    | 'position_missed'
    | 'time_missed'
    | 'timeout'
    | 'clear'
    | 'victory'
    | null;
  checkpointTimeSec?: number | null;
  checkpointFlashActive?: boolean;
  empActive?: boolean;
  tirePunctureActive?: boolean;
  jammerReady?: boolean;
  jammerCharge?: number;
  jammerCooldownSec?: number;
  jammerActive?: boolean;
  slipstreamActive?: boolean;
  slipstreamCharge?: number;
  timeAttackBestSec?: number | null;
  timeAttackDeltaSec?: number | null;
  timeAttackHasGhost?: boolean;
  timeAttackNewRecord?: boolean;
  timeAttackBeatGhost?: boolean;
  bannerText: string | null;
  unlockedCars: LegendaryCarId[];
  unlockedBonusTracks: BonusTrackId[];
  newlyUnlockedCars: LegendaryCarId[];
  newlyUnlockedBonusTracks: BonusTrackId[];
  raceTelemetry?: RaceTelemetry;
  campaignObjective?: CampaignObjectiveSnapshot;
  campaignGoalResults?: CampaignGoalSnapshot[];
  campaignActChampionshipComplete?: boolean;
  tutorialEnabled?: boolean;
  credits?: number;
  scrap?: number;
  lastRewardBreakdown?: RewardBreakdown | null;
  campaignRank?: number;
  liveRank?: number;
  rankStart?: number;
  rankTarget?: number;
  rivalsOvertaken?: number;
  rivalsTotal?: number;
  lastSplit?: CheckpointSplit | null;
  splitFlashActive?: boolean;
  checkpointSplits?: CheckpointSplit[];
  rankPassEvent?: RankPassEvent | null;
  theRunTargetTimeMs?: number;
  repairBayAheadMeters?: number | null;
  repairBayUrgent?: boolean;
  repairBayActive?: boolean;
  currentLap?: number;
  totalLaps?: number;
  currentLapTimeSec?: number;
  bestLapTimeSec?: number | null;
  lastLapTimeSec?: number | null;
  rioSectorName?: string;
  roadWidthMeters?: number;
}

export type PartSlot = 'engine' | 'chassis' | 'nitro' | 'armor';
export type PartFamily = 'apex' | 'drift' | 'interceptor';
export type PartLevel = 1 | 2 | 3;
export type PartId = `${PartSlot}_${PartFamily}`;

export interface EquippedPartItem {
  id: PartId;
  slot: PartSlot;
  family: PartFamily;
  level: PartLevel;
}

export interface ActiveSetBonus {
  family: PartFamily;
  count: number;
  tier: 0 | 1 | 2;
  label: string;
  effectText: string;
}

export interface RewardBreakdown {
  credits: {
    baseCompletion: number;
    victoryBonus: number;
    tacticalGoalsFirstTime: number;
    tacticalGoalsRepeat: number;
    actChampionship: number;
    drivingSkill: number;
    total: number;
  };
  scrap: {
    policeTakedowns: number;
    highStarsSurvival: number;
    cleanJumps: number;
    actChampionship: number;
    specialBonus: number;
    total: number;
  };
  details: {
    trackId: AnyTrackId;
    actId?: CampaignActId;
    newlyCompletedGoalsCount: number;
    repeatedGoalsCount: number;
    actChampionshipJustCompleted: boolean;
    cleanNearMisses: number;
    extremeNearMisses: number;
    slingshots: number;
    cleanJumps: number;
    policeTakedowns: number;
    maxStarsSurvived: WantedLevel;
    didWin: boolean;
    didFinish: boolean;
  };
}

export interface EconomyState {
  credits: number;
  scrap: number;
  ownedParts: Partial<Record<PartId, PartLevel>>;
  carLoadouts: Partial<Record<CarId, Partial<Record<PartSlot, PartFamily>>>>;
  awardedFirstTimeGoals: string[];
  awardedActChampionships: CampaignActId[];
  dismantledCount: number;
  migratedWelcomeGranted: boolean;
}

export interface CampaignObjectiveSnapshot {
  kind: 'finish_1st' | 'target_time';
  label: string;
  shortLabel: string;
  targetTimeSec?: number;
  met: boolean;
}

export interface CampaignGoalSnapshot {
  id: string;
  label: string;
  shortLabel: string;
  currentValue: number;
  targetValue: number;
  completed: boolean;
  newlyCompleted?: boolean;
}

export interface CheckpointSplit {
  cp: 1 | 2;
  deltaMs: number;
  raceTimeMs?: number;
  expectedTimeMs?: number;
}

export interface RankPassEvent {
  id: number;
  fromRank: number;
  toRank: number;
  rivalsOvertaken: number;
  rivalsTotal: number;
  raceTimeMs: number;
}

export interface RaceTelemetry {
  position: number;
  raceTimeMs: number;
  cleanNearMisses: number;
  extremeNearMisses: number;
  slipstreamSeconds: number;
  slingshots: number;
  policeTakedowns: number;
  cleanJumps: number;
  maxStarsSurvived: WantedLevel;
  score: number;
  liveRank?: number;
  rankStart?: number;
  rankTarget?: number;
  rivalsOvertaken?: number;
  rivalsTotal?: number;
  lastSplit?: CheckpointSplit | null;
  campaignRank?: number;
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
export const TAKEDOWN_UNLOCK_STORAGE_KEY = 'turbo_road_16_takedown_unlock';
export const STAGE_RECORDS_STORAGE_KEY = 'apex_96_stage_records';
export const CAMPAIGN_UNLOCK_STORAGE_KEY = 'apex_96_campaign_unlock';
export const CAREER_STATS_STORAGE_KEY = 'apex96_stats';
export const UNLOCKS_STORAGE_KEY = 'apex96_unlocks';
export const TIME_ATTACK_GHOSTS_STORAGE_KEY = 'apex96_ta_ghosts';
export const SAVE_VERSION_STORAGE_KEY = 'apex96_save_version';
export const SAVE_TACTICAL_V4_KEY = 'apex96_campaign_v4_migrated';
export const SAVE_BACKUP_PRE_V3_STORAGE_KEY = 'apex96_save_backup_pre_v3';
export const LEGACY_TRACK_RECORDS_STORAGE_KEY = 'apex96_legacy_track_records_v2';
export const ECONOMY_STORAGE_KEY = 'apex96_economy_v1';
export const SAVE_THE_RUN_V5_KEY = 'apex96_the_run_v5_migrated';

export type WantedLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface PoliceCap {
  maxStars: WantedLevel;
  allowHeli: boolean;
  allowEMP: boolean;
  allowSpikes: boolean;
  allowHeavyBlocks: boolean;
}

export type PoliceEvadePhase = 'idle' | 'evading' | 'respite';

export interface PoliceEvadeState {
  phase: PoliceEvadePhase;
  cleanTimerSec: number;
  evadeTimerSec: number;
  evadeProgress: number;
  respiteTimerSec: number;
}

export type PoliceChaosEvent =
  | 'police_ram'
  | 'police_takedown'
  | 'rival_takedown'
  | 'roadblock_smash'
  | 'traffic_crash'
  | 'high_speed_prop_smash'
  | 'extreme_near_miss'
  | 'nitro_near_police'
  | 'pit_maneuver';

export interface PoliceChaosHeatState {
  heat: number;
  starLevel: WantedLevel;
  cleanTimeSec: number;
  zeroHeatCalmSec: number;
  pursuitCalledOff: boolean;
  eventCooldowns: Record<string, number>;
}
