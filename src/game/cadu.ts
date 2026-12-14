import { PLAYER_PIT_FISHTAIL_DURATION_SEC } from './constants';
import {
  applyPlayerHeal,
  cancelPoliceEvade,
  clamp,
  getEffectiveRoadBoundsAtWorldY,
  getMaxHeatForStarCap,
  getPoliceCap,
  laneToRoadOffset,
  RoadBounds,
} from './physics';
import { getTrackConfig, StageTheme } from './stages';
import {
  AnyTrackId,
  CANVAS_W,
  GameMode,
  LANE_COUNT,
  NemesisState,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  PlayerState,
  PoliceChaosHeatState,
  PoliceEvadeState,
  RivalState,
  RoadHazard,
  SkidDirection,
  TrafficCar,
  WantedLevel,
} from './types';

export const CADU_DEBUG = false;

/**
 * Urban, coastal boardwalk, suburban, and port biomes where a street cat naturally lives.
 * Explicitly excludes bridges, tunnels, deserts, isolated mountain/final highways, ice, and lava canyons.
 */
export const ALLOWED_CADU_THEMES: ReadonlySet<StageTheme> = new Set<StageTheme>([
  'coast',
  'suburb',
  'port',
  'neon_city',
  'cyber_overdrive',
]);

export const CADU_CONFIG = {
  firstUrbanCheckMinMeters: 45, // Good chance right in the 1st urban stretch for Preview validation
  firstUrbanCheckMaxMeters: 95,
  firstUrbanSpawnChance: 0.85, // High probability in 1st urban window, with 1 retry in the first urban stretch
  firstUrbanRetryDelayMeters: 75,
  sporadicMinIntervalMeters: 950, // Sporadic long variable interval after 1st appearance
  sporadicMaxIntervalMeters: 2100,
  sporadicSpawnChance: 0.35, // Probabilistic roll so subsequent appearances feel like a rare surprise
  sporadicSkipRetryMinMeters: 620,
  sporadicSkipRetryMaxMeters: 1250,
  bridgeSafetyMarginProgress: 0.06, // Never spawn on or just before a bridge/viaduct
  narrowSafetyMarginProgress: 0.05, // Never spawn on or just before a narrowed choke point
  spawnScreenY: -22,
  despawnBehindMarginPx: 52,
  spriteWidthPx: 24, // ~1.7x larger pixel-art sprite (24x26)
  spriteHeightPx: 26,
  hitboxScale: 0.78, // Generous, accurate 18.7 x 20.3 px hitbox inside 24x26 visual sprite
  startCurbEdgeOffsetPx: 8, // Starts visible at inner edge of the curb
  sittingEdgeOffsetPx: 30, // Trots into the playable outer asphalt lane (17px inside guardrail wall limit!)
  feintAmplitudePx: 6, // Cheeky lateral feint/sway inside the outer lane to provoke the player
  feintFrequencyRad: 7.5,
  walkTriggerScreenY: 16, // Begins lateral trot into the outer lane + curious meow when entering top of screen
  walkDurationSec: 0.42, // Quick eye-catching lateral trot into the outer lane
  walkAnimFps: 9, // Fast 2-frame paw/tail trot animation while entering lane
  sitAnimFps: 4.5, // Cheeky 2-frame tail wag & paw shift while taunting in the outer lane
  jumpLandingEdgeOffsetPx: -8, // Leaps back onto the curb/sidewalk, remaining visible & wagging tail unharmed
  minScreenMarginXpx: 18,
  propClearanceYpx: 48,
  propClearanceXpx: 34,
  jumpDurationSec: 0.38,
  jumpArcPeakPx: 15,
  emojiDurationSec: 1.25,
  emojiRisePx: 28,
  playerKarmaEffectSec: 1.0,
  damageMaxHpPercent: 0.15,
  speedLossPercent: 0.4,
  rewardMinLateralPx: 0, // Any clean pass without overlapping Cadu's hitbox
  rewardMaxLateralPx: 96, // Covers same outer lane or adjacent lane
  rewardMinSpeedRatio: 0, // Triggers regardless of speed (20 km/h or 470 km/h)
  rewardNosBonusPercent: 20,
  rewardHealMaxHpPercent: 0.05,
} as const;

export type CaduPhase =
  | 'unspawned'
  | 'entering'
  | 'sitting'
  | 'jumping'
  | 'inactive'
  | 'despawned';

export interface CaduAabb {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CaduState {
  phase: CaduPhase;
  spawnCountThisRun: number;
  initialUrbanAttemptCount: number;
  nextSpawnDistanceMeters: number;
  worldY: number;
  spawnProgress: number;
  side: -1 | 1;
  edgeOffsetPx: number;
  walkTimerSec: number;
  feintTimerSec: number;
  enterMeowPlayed: boolean;
  jumpStartEdgeOffsetPx: number;
  jumpTargetEdgeOffsetPx: number;
  jumpTimerSec: number;
  animTimerSec: number;
  karmaTriggered: boolean;
  rewardTriggered: boolean;
  emojiTimerSec: number;
  emojiKind: 'none' | 'karma' | 'reward';
  glowTimerSec: number;
  prevPlayerX: number;
  prevPlayerY: number;
  prevCatScreenY: number;
  prevCatX: number;
  hasPrevFrame: boolean;
}

/**
 * Checks whether Cadu is allowed to appear at the given track and progress.
 * - Forbidden in tunnels, bridges/viaducts, narrow choke points, deserts, canyons, mountains, and isolated highways.
 * - Allowed only in urban/city/coast/boardwalk/suburb/port tracks outside bridges and narrow segments.
 */
export function canCaduSpawnAtTrackPoint(
  trackId: AnyTrackId,
  progress: number,
  roadBounds?: Pick<RoadBounds, 'narrowed'>
): boolean {
  const stage = getTrackConfig(trackId);
  if (stage.isTunnel) return false;
  if (!ALLOWED_CADU_THEMES.has(stage.theme)) return false;
  if (progress < 0.02 || progress > 0.92) return false;
  if (roadBounds?.narrowed) return false;

  if (stage.bridgeRange) {
    const [bStart, bEnd] = stage.bridgeRange;
    if (
      progress >= bStart - CADU_CONFIG.bridgeSafetyMarginProgress &&
      progress <= bEnd + CADU_CONFIG.bridgeSafetyMarginProgress * 0.6
    ) {
      return false;
    }
  }

  if (stage.narrowRange) {
    const [nStart, nEnd] = stage.narrowRange;
    if (
      progress >= nStart - CADU_CONFIG.narrowSafetyMarginProgress &&
      progress <= nEnd + CADU_CONFIG.narrowSafetyMarginProgress * 0.6
    ) {
      return false;
    }
  }

  return true;
}

export function computeNextSporadicIntervalMeters(rng: () => number = Math.random): number {
  const span =
    CADU_CONFIG.sporadicMaxIntervalMeters - CADU_CONFIG.sporadicMinIntervalMeters;
  return Math.round(CADU_CONFIG.sporadicMinIntervalMeters + clamp(rng(), 0, 1) * span);
}

export function createInitialCaduState(): CaduState {
  return {
    phase: 'unspawned',
    spawnCountThisRun: 0,
    initialUrbanAttemptCount: 0,
    nextSpawnDistanceMeters: CADU_CONFIG.firstUrbanCheckMinMeters,
    worldY: 0,
    spawnProgress: 0,
    side: 1,
    edgeOffsetPx: CADU_CONFIG.startCurbEdgeOffsetPx,
    walkTimerSec: 0,
    feintTimerSec: 0,
    enterMeowPlayed: false,
    jumpStartEdgeOffsetPx: CADU_CONFIG.sittingEdgeOffsetPx,
    jumpTargetEdgeOffsetPx: CADU_CONFIG.jumpLandingEdgeOffsetPx,
    jumpTimerSec: 0,
    animTimerSec: 0,
    karmaTriggered: false,
    rewardTriggered: false,
    emojiTimerSec: 0,
    emojiKind: 'none',
    glowTimerSec: 0,
    prevPlayerX: 0,
    prevPlayerY: 0,
    prevCatScreenY: -999,
    prevCatX: 0,
    hasPrevFrame: false,
  };
}

export function resetCaduState(state?: CaduState, isPauseResume = false): CaduState {
  if (isPauseResume && state) {
    return {
      ...state,
      emojiTimerSec: 0,
      emojiKind: 'none',
      glowTimerSec: 0,
      hasPrevFrame: false,
    };
  }
  return createInitialCaduState();
}

export function getCaduScreenY(catWorldY: number, playerY: number, trackDistance: number): number {
  return playerY - (catWorldY - trackDistance);
}

export function getCaduWorldX(
  roadBounds: Pick<RoadBounds, 'left' | 'right'>,
  side: -1 | 1,
  edgeOffsetPx: number
): number {
  const rawX = side === -1 ? roadBounds.left + edgeOffsetPx : roadBounds.right - edgeOffsetPx;
  return clamp(rawX, CADU_CONFIG.minScreenMarginXpx, CANVAS_W - CADU_CONFIG.minScreenMarginXpx);
}

export function getCaduHitbox(catX: number, catY: number): CaduAabb {
  return {
    x: catX,
    y: catY,
    width: CADU_CONFIG.spriteWidthPx * CADU_CONFIG.hitboxScale,
    height: CADU_CONFIG.spriteHeightPx * CADU_CONFIG.hitboxScale,
  };
}

/**
 * Continuous swept AABB vs AABB collision check (Minkowski sum + Liang-Barsky slab intersection).
 * Guarantees 100% reliable collision from 20 km/h up to 470+ km/h at any frame delta (dt).
 */
export function sweptBoxesOverlap(
  prevA: CaduAabb,
  currA: CaduAabb,
  prevB: CaduAabb,
  currB: CaduAabb
): boolean {
  const halfW = (currA.width + currB.width) * 0.5;
  const halfH = (currA.height + currB.height) * 0.5;

  const relStartX = prevA.x - prevB.x;
  const relStartY = prevA.y - prevB.y;
  const relEndX = currA.x - currB.x;
  const relEndY = currA.y - currB.y;

  if (
    (Math.abs(relStartX) <= halfW && Math.abs(relStartY) <= halfH) ||
    (Math.abs(relEndX) <= halfW && Math.abs(relEndY) <= halfH)
  ) {
    return true;
  }

  const dx = relEndX - relStartX;
  const dy = relEndY - relStartY;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-6) {
    if (Math.abs(relStartX) > halfW) return false;
  } else {
    const invDx = 1 / dx;
    let t1 = (-halfW - relStartX) * invDx;
    let t2 = (halfW - relStartX) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dy) < 1e-6) {
    if (Math.abs(relStartY) > halfH) return false;
  } else {
    const invDy = 1 / dy;
    let t1 = (-halfH - relStartY) * invDy;
    let t2 = (halfH - relStartY) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMin <= tMax && tMax >= 0 && tMin <= 1;
}

export function findSafeCaduJumpLandingOffset(
  side: -1 | 1,
  catScreenY: number,
  roadBounds: Pick<RoadBounds, 'left' | 'right' | 'center'>,
  hazards: (Pick<RoadHazard, 'y' | 'roadOffsetX'> &
    Partial<Pick<RoadHazard, 'width' | 'height' | 'active'>>)[],
  canvasW = CANVAS_W
): number {
  const candidates = [CADU_CONFIG.jumpLandingEdgeOffsetPx, -12, -5, -15];
  for (const offset of candidates) {
    const x = getCaduWorldX(roadBounds, side, offset);
    if (x < CADU_CONFIG.minScreenMarginXpx || x > canvasW - CADU_CONFIG.minScreenMarginXpx) {
      continue;
    }
    const overlapsHazard = hazards.some((h) => {
      if (h.active === false) return false;
      const hx = roadBounds.center + h.roadOffsetX;
      const hw = (h.width ?? 20) * 0.5 + CADU_CONFIG.spriteWidthPx * 0.5 + 4;
      const hh = (h.height ?? 20) * 0.5 + CADU_CONFIG.spriteHeightPx * 0.5 + 6;
      return Math.abs(hx - x) <= hw && Math.abs(h.y - catScreenY) <= hh;
    });
    if (!overlapsHazard) {
      return offset;
    }
  }
  return CADU_CONFIG.jumpLandingEdgeOffsetPx;
}

export interface CaduKarmaOutcome {
  nextHp: number;
  damageDealt: number;
  nextSpeedKmh: number;
  nextStarLevel: WantedLevel;
  nextHeat: number;
  triggersPolice: boolean;
}

export function computeCaduKarmaOutcome(params: {
  playerHp: number;
  playerMaxHp: number;
  playerSpeedKmh: number;
  mode: GameMode;
  trackIndex: number;
}): CaduKarmaOutcome {
  const { playerHp, playerMaxHp, playerSpeedKmh, mode, trackIndex } = params;
  const rawDamage = Math.max(1, Math.round(playerMaxHp * CADU_CONFIG.damageMaxHpPercent));
  const nextHp = Math.max(1, Math.min(playerHp, playerHp - rawDamage));
  const damageDealt = Math.max(0, playerHp - nextHp);
  const nextSpeedKmh = Math.max(0, playerSpeedKmh * (1 - CADU_CONFIG.speedLossPercent));

  const cap = getPoliceCap(mode, trackIndex);
  const nextStarLevel = cap.maxStars;
  const nextHeat = getMaxHeatForStarCap(cap.maxStars);

  return {
    nextHp,
    damageDealt,
    nextSpeedKmh,
    nextStarLevel,
    nextHeat,
    triggersPolice: cap.maxStars > 0,
  };
}

export interface CaduRespectRewardOutcome {
  nextHp: number;
  healedHp: number;
  nextNos: number;
}

export function computeCaduRespectReward(params: {
  playerHp: number;
  playerMaxHp: number;
  playerNos: number;
}): CaduRespectRewardOutcome {
  const { playerHp, playerMaxHp, playerNos } = params;
  const healAmount = Math.max(1, Math.round(playerMaxHp * CADU_CONFIG.rewardHealMaxHpPercent));
  const healResult = applyPlayerHeal(playerHp, playerMaxHp, healAmount);
  const nextNos = clamp(playerNos + CADU_CONFIG.rewardNosBonusPercent, 0, 100);

  return {
    nextHp: healResult.hp,
    healedHp: healResult.healed,
    nextNos,
  };
}

/**
 * Checks if the player car passed near Cadu (same outer lane or adjacent lane) without hitting him,
 * regardless of speed (works at 20 km/h or 470 km/h).
 */
export function checkCaduRespectPass(params: {
  prevPlayerBox: CaduAabb;
  currPlayerBox: CaduAabb;
  prevCatBox: CaduAabb;
  currCatBox: CaduAabb;
  playerSpeedKmh?: number;
  playerMaxSpeedKmh?: number;
}): boolean {
  const { prevPlayerBox, currPlayerBox, prevCatBox, currCatBox } = params;

  if (sweptBoxesOverlap(prevPlayerBox, currPlayerBox, prevCatBox, currCatBox)) {
    return false;
  }

  const prevRelY = prevCatBox.y - prevPlayerBox.y;
  const currRelY = currCatBox.y - currPlayerBox.y;
  const halfHeights = (currPlayerBox.height + currCatBox.height) * 0.5;
  const crossedOrBesideY =
    (prevRelY <= 0 && currRelY >= 0) ||
    Math.abs(currRelY) <= halfHeights ||
    (currRelY >= 0 && currRelY <= halfHeights + 14);

  if (!crossedOrBesideY) {
    return false;
  }

  const dy = currRelY - prevRelY;
  const t = Math.abs(dy) > 1e-4 ? clamp(-prevRelY / dy, 0, 1) : 1;
  const pX = prevPlayerBox.x + (currPlayerBox.x - prevPlayerBox.x) * t;
  const cX = prevCatBox.x + (currCatBox.x - prevCatBox.x) * t;

  const centerDx = Math.abs(pX - cX);
  const halfWidths = (currPlayerBox.width + currCatBox.width) * 0.5;
  const lateralGapPx = Math.max(0, centerDx - halfWidths);

  return (
    lateralGapPx >= CADU_CONFIG.rewardMinLateralPx &&
    lateralGapPx <= CADU_CONFIG.rewardMaxLateralPx
  );
}

export interface StepCaduParams {
  state: CaduState;
  dt: number;
  trackId: AnyTrackId;
  trackIndex: number;
  isTunnel?: boolean;
  mode: GameMode;
  mirrorMode: boolean;
  sectorLevel: number;
  distanceMeters: number;
  stageDistanceMeters: number;
  trackDistance: number;
  canvasH: number;
  player: PlayerState;
  playerMaxSpeedKmh: number;
  traffic: TrafficCar[];
  rival: RivalState | null;
  nemesis: NemesisState;
  hazards: RoadHazard[];
  wantedLevel: WantedLevel;
  chaosHeatState: PoliceChaosHeatState;
  evadeState: PoliceEvadeState;
  rng?: () => number;
}

export interface StepCaduResult {
  wantedLevel: WantedLevel;
  chaosHeatState: PoliceChaosHeatState;
  evadeState: PoliceEvadeState;
  enterMeowTriggeredNow: boolean;
  karmaTriggeredNow: boolean;
  rewardTriggeredNow: boolean;
}

export function stepCaduState(params: StepCaduParams): StepCaduResult {
  const {
    state,
    dt,
    trackId,
    trackIndex,
    mode,
    mirrorMode,
    sectorLevel,
    distanceMeters,
    stageDistanceMeters,
    trackDistance,
    canvasH,
    player,
    playerMaxSpeedKmh,
    traffic,
    hazards,
    rng = Math.random,
  } = params;

  let nextWantedLevel = params.wantedLevel;
  let nextChaosHeatState = params.chaosHeatState;
  let nextEvadeState = params.evadeState;
  let enterMeowTriggeredNow = false;
  let karmaTriggeredNow = false;
  let rewardTriggeredNow = false;

  state.animTimerSec += dt;
  if (state.emojiTimerSec > 0) {
    state.emojiTimerSec = Math.max(0, state.emojiTimerSec - dt);
    if (state.emojiTimerSec <= 0) {
      state.emojiKind = 'none';
    }
  }
  if (state.glowTimerSec > 0) {
    state.glowTimerSec = Math.max(0, state.glowTimerSec - dt);
  }

  // 1. Coherent Urban/Coastal & Sporadic Probabilistic Spawn (never on bridges, tunnels, deserts, or narrow choke points)
  if (
    (state.phase === 'unspawned' || state.phase === 'despawned') &&
    state.emojiTimerSec <= 0 &&
    distanceMeters >= state.nextSpawnDistanceMeters
  ) {
    const spawnScreenY = CADU_CONFIG.spawnScreenY;
    const spawnWorldY = trackDistance + (player.y - spawnScreenY);
    const deltaMeters = (player.y - spawnScreenY) * 0.42;
    const spawnProgress = clamp(
      (distanceMeters + deltaMeters) / Math.max(1, stageDistanceMeters),
      0,
      1
    );

    const roadBounds = getEffectiveRoadBoundsAtWorldY(
      trackId,
      spawnWorldY,
      spawnProgress,
      mirrorMode,
      sectorLevel
    );

    const isAllowedSpot = canCaduSpawnAtTrackPoint(trackId, spawnProgress, roadBounds);

    if (!isAllowedSpot) {
      // Currently in a bridge, tunnel, narrow choke point, or non-urban biome: check again after 140m
      state.nextSpawnDistanceMeters = distanceMeters + 140;
    } else {
      const isInitialUrbanWindow =
        state.spawnCountThisRun === 0 && state.initialUrbanAttemptCount < 2;
      const chance = isInitialUrbanWindow
        ? state.initialUrbanAttemptCount === 0
          ? CADU_CONFIG.firstUrbanSpawnChance
          : 1.0
        : CADU_CONFIG.sporadicSpawnChance;

      state.initialUrbanAttemptCount += 1;

      if (rng() <= chance) {
        const preferredSide: -1 | 1 =
          (state.spawnCountThisRun + Math.floor(rng() * 2)) % 2 === 0 ? 1 : -1;
        const catX = getCaduWorldX(roadBounds, preferredSide, CADU_CONFIG.startCurbEdgeOffsetPx);

        state.phase = 'entering';
        state.spawnCountThisRun += 1;
        state.nextSpawnDistanceMeters =
          distanceMeters + computeNextSporadicIntervalMeters(rng);
        state.worldY = spawnWorldY;
        state.spawnProgress = spawnProgress;
        state.side = preferredSide;
        state.edgeOffsetPx = CADU_CONFIG.startCurbEdgeOffsetPx;
        state.walkTimerSec = 0;
        state.feintTimerSec = 0;
        state.enterMeowPlayed = false;
        state.jumpStartEdgeOffsetPx = CADU_CONFIG.sittingEdgeOffsetPx;
        state.jumpTargetEdgeOffsetPx = CADU_CONFIG.jumpLandingEdgeOffsetPx;
        state.jumpTimerSec = 0;
        state.karmaTriggered = false;
        state.rewardTriggered = false;
        state.emojiTimerSec = 0;
        state.emojiKind = 'none';
        state.glowTimerSec = 0;
        state.prevPlayerX = player.x;
        state.prevPlayerY = player.y;
        state.prevCatScreenY = spawnScreenY;
        state.prevCatX = catX;
        state.hasPrevFrame = true;
      } else {
        // Probabilistic miss: schedule next check window
        const retryDelay = isInitialUrbanWindow
          ? CADU_CONFIG.firstUrbanRetryDelayMeters
          : Math.round(
              CADU_CONFIG.sporadicSkipRetryMinMeters +
                clamp(rng(), 0, 1) *
                  (CADU_CONFIG.sporadicSkipRetryMaxMeters -
                    CADU_CONFIG.sporadicSkipRetryMinMeters)
            );
        state.nextSpawnDistanceMeters = distanceMeters + retryDelay;
      }
    }
  }

  if (state.phase === 'unspawned' || state.phase === 'despawned') {
    state.prevPlayerX = player.x;
    state.prevPlayerY = player.y;
    return {
      wantedLevel: nextWantedLevel,
      chaosHeatState: nextChaosHeatState,
      evadeState: nextEvadeState,
      enterMeowTriggeredNow,
      karmaTriggeredNow,
      rewardTriggeredNow,
    };
  }

  const currScreenY = getCaduScreenY(state.worldY, player.y, trackDistance);
  const catBounds = getEffectiveRoadBoundsAtWorldY(
    trackId,
    state.worldY,
    state.spawnProgress,
    mirrorMode,
    sectorLevel
  );

  // 2. Step lateral trot from curb into the outer asphalt lane + cheeky feint/sway inside the lane
  if (state.phase === 'entering') {
    if (currScreenY >= CADU_CONFIG.walkTriggerScreenY) {
      if (!state.enterMeowPlayed) {
        state.enterMeowPlayed = true;
        enterMeowTriggeredNow = true;
      }
      state.walkTimerSec += dt;
      const t = clamp(state.walkTimerSec / CADU_CONFIG.walkDurationSec, 0, 1);
      const easeOut = 1 - (1 - t) * (1 - t);
      state.edgeOffsetPx =
        CADU_CONFIG.startCurbEdgeOffsetPx +
        (CADU_CONFIG.sittingEdgeOffsetPx - CADU_CONFIG.startCurbEdgeOffsetPx) * easeOut;
      if (t >= 1) {
        state.edgeOffsetPx = CADU_CONFIG.sittingEdgeOffsetPx;
        state.phase = 'sitting';
      }
    }
  } else if (state.phase === 'sitting') {
    // Cheeky lateral feint/sway inside the outer asphalt lane while watching the oncoming car
    state.feintTimerSec += dt;
    const feintShift =
      Math.sin(state.feintTimerSec * CADU_CONFIG.feintFrequencyRad) *
      CADU_CONFIG.feintAmplitudePx;
    state.edgeOffsetPx = CADU_CONFIG.sittingEdgeOffsetPx + feintShift;
  } else if (state.phase === 'jumping') {
    // Agile 0.38s acrobatic dodge leap back onto the curb/sidewalk
    state.jumpTimerSec += dt;
    const t = clamp(state.jumpTimerSec / CADU_CONFIG.jumpDurationSec, 0, 1);
    const easeOut = 1 - (1 - t) * (1 - t);
    state.edgeOffsetPx =
      state.jumpStartEdgeOffsetPx +
      (state.jumpTargetEdgeOffsetPx - state.jumpStartEdgeOffsetPx) * easeOut;
    if (t >= 1) {
      state.edgeOffsetPx = state.jumpTargetEdgeOffsetPx;
      state.phase = 'inactive';
    }
  }

  const currCatX = getCaduWorldX(catBounds, state.side, state.edgeOffsetPx);

  // Clear any roadside prop/cone hazard near Cadu and guide NPC traffic into inner lanes so Cadu stays clearly reachable
  for (let i = hazards.length - 1; i >= 0; i--) {
    const h = hazards[i];
    if (
      (h.kind === 'roadside_sign' ||
        h.kind === 'roadside_barrel' ||
        h.kind === 'roadside_hydrant' ||
        h.kind === 'cone') &&
      Math.abs(h.y - currScreenY) < CADU_CONFIG.propClearanceYpx &&
      Math.abs(catBounds.center + h.roadOffsetX - currCatX) < CADU_CONFIG.propClearanceXpx
    ) {
      hazards.splice(i, 1);
    }
  }

  if (state.phase === 'entering' || state.phase === 'sitting') {
    const outerLane = state.side === -1 ? 0 : LANE_COUNT - 1;
    const safeInnerLane = state.side === -1 ? 1 : LANE_COUNT - 2;
    const safeInnerOffset = laneToRoadOffset(safeInnerLane);
    for (let i = 0; i < traffic.length; i++) {
      const c = traffic[i];
      if (Math.abs(c.y - currScreenY) < 110 && Math.abs(c.x - currCatX) < 36) {
        c.lane = safeInnerLane;
        c.targetLane = safeInnerLane;
        c.roadOffsetX = safeInnerOffset;
        c.x = catBounds.center + safeInnerOffset;
      } else if (
        c.y < currScreenY &&
        currScreenY - c.y < 160 &&
        (c.lane === outerLane || c.targetLane === outerLane)
      ) {
        c.targetLane = safeInnerLane;
      }
    }
  }

  const prevCatX = state.hasPrevFrame ? state.prevCatX : currCatX;
  const prevCatY = state.hasPrevFrame ? state.prevCatScreenY : currScreenY;
  const prevPlayerX = state.hasPrevFrame ? state.prevPlayerX : player.x;
  const prevPlayerY = state.hasPrevFrame ? state.prevPlayerY : player.y;

  const prevCatBox = getCaduHitbox(prevCatX, prevCatY);
  const currCatBox = getCaduHitbox(currCatX, currScreenY);
  const prevPlayerBox: CaduAabb = {
    x: prevPlayerX,
    y: prevPlayerY,
    width: PLAYER_WIDTH,
    height: PLAYER_HEIGHT,
  };
  const currPlayerBox: CaduAabb = {
    x: player.x,
    y: player.y,
    width: PLAYER_WIDTH,
    height: PLAYER_HEIGHT,
  };

  // 3. Player impact & Silent Respect Reward checks (active both while trotting into the lane and taunting in the lane!)
  if (state.phase === 'entering' || state.phase === 'sitting') {
    const playerHitCat =
      player.crashTimer <= 0 &&
      (player.z ?? 0) < 6 &&
      !state.karmaTriggered &&
      sweptBoxesOverlap(prevPlayerBox, currPlayerBox, prevCatBox, currCatBox);

    if (playerHitCat) {
      state.karmaTriggered = true;
      state.rewardTriggered = true;
      karmaTriggeredNow = true;

      // Acrobatic dodge leap back onto the curb/sidewalk, sitting unharmed & wagging tail
      state.phase = 'jumping';
      state.jumpTimerSec = 0;
      state.jumpStartEdgeOffsetPx = state.edgeOffsetPx;
      state.jumpTargetEdgeOffsetPx = findSafeCaduJumpLandingOffset(
        state.side,
        currScreenY,
        catBounds,
        hazards
      );
      state.emojiKind = 'karma';
      state.emojiTimerSec = CADU_CONFIG.emojiDurationSec;
      state.glowTimerSec = CADU_CONFIG.emojiDurationSec;

      // Apply Instant Karma to player reusing existing damage, spin/skid, and police cap rules
      const maxHp = player.maxHp ?? 200;
      const karma = computeCaduKarmaOutcome({
        playerHp: player.hp ?? maxHp,
        playerMaxHp: maxHp,
        playerSpeedKmh: player.speedKmh,
        mode,
        trackIndex,
      });

      player.hp = karma.nextHp;
      player.speedKmh = karma.nextSpeedKmh;
      player.nosActive = false;

      // Strong spin/skid reaction (~1.0s) away from the curb
      const reboundDir: SkidDirection = state.side === -1 ? 1 : -1;
      player.skidDir = reboundDir;
      player.skidTimer = CADU_CONFIG.playerKarmaEffectSec;
      player.skidRecoveryProgress = 0;
      player.pitFishtailTimer = Math.max(
        player.pitFishtailTimer ?? 0,
        PLAYER_PIT_FISHTAIL_DURATION_SEC
      );
      player.pitFishtailDir = reboundDir;
      player.pitFishtailPhase = 0;
      player.recoilVx = reboundDir * 195;
      player.recoilTimer = 0.28;
      player.driftAngle = reboundDir * 0.82;

      if (karma.triggersPolice) {
        nextWantedLevel = karma.nextStarLevel;
        nextChaosHeatState = {
          ...nextChaosHeatState,
          starLevel: karma.nextStarLevel,
          heat: karma.nextHeat,
          cleanTimeSec: 0,
          zeroHeatCalmSec: 0,
          pursuitCalledOff: false,
        };
        nextEvadeState = cancelPoliceEvade(nextEvadeState);
      }
    } else if (
      !state.rewardTriggered &&
      !state.karmaTriggered &&
      player.crashTimer <= 0 &&
      checkCaduRespectPass({
        prevPlayerBox,
        currPlayerBox,
        prevCatBox,
        currCatBox,
        playerSpeedKmh: player.speedKmh,
        playerMaxSpeedKmh,
      })
    ) {
      state.rewardTriggered = true;
      rewardTriggeredNow = true;
      state.emojiKind = 'reward';
      state.emojiTimerSec = CADU_CONFIG.emojiDurationSec;
      state.glowTimerSec = CADU_CONFIG.emojiDurationSec;

      const maxHp = player.maxHp ?? 200;
      const reward = computeCaduRespectReward({
        playerHp: player.hp ?? maxHp,
        playerMaxHp: maxHp,
        playerNos: player.nos,
      });
      player.hp = reward.nextHp;
      player.nos = reward.nextNos;
      if (reward.healedHp > 0) {
        player.repairAuraTimer = Math.max(player.repairAuraTimer ?? 0, 0.55);
      }
    }
  }

  // 4. Off-screen despawn behind the camera
  if (
    currScreenY > canvasH + CADU_CONFIG.despawnBehindMarginPx &&
    state.emojiTimerSec <= 0
  ) {
    state.phase = 'despawned';
    state.hasPrevFrame = false;
  } else {
    state.prevPlayerX = player.x;
    state.prevPlayerY = player.y;
    state.prevCatScreenY = currScreenY;
    state.prevCatX = currCatX;
    state.hasPrevFrame = true;
  }

  return {
    wantedLevel: nextWantedLevel,
    chaosHeatState: nextChaosHeatState,
    evadeState: nextEvadeState,
    enterMeowTriggeredNow,
    karmaTriggeredNow,
    rewardTriggeredNow,
  };
}

export interface RenderCaduParams {
  ctx: CanvasRenderingContext2D;
  state: CaduState;
  sitFrames: [HTMLCanvasElement, HTMLCanvasElement];
  jumpFrames: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement];
  trackId: AnyTrackId;
  mirrorMode: boolean;
  sectorLevel: number;
  distanceMeters: number;
  stageDistanceMeters: number;
  trackDistance: number;
  playerY: number;
  canvasH: number;
}

export function renderCaduState(params: RenderCaduParams): void {
  const {
    ctx,
    state,
    sitFrames,
    jumpFrames,
    trackId,
    mirrorMode,
    sectorLevel,
    trackDistance,
    playerY,
    canvasH,
  } = params;

  if (state.phase === 'unspawned' || state.phase === 'despawned') {
    return;
  }

  const screenY = getCaduScreenY(state.worldY, playerY, trackDistance);
  if (screenY < -52 || screenY > canvasH + 56) {
    return;
  }

  const roadBounds = getEffectiveRoadBoundsAtWorldY(
    trackId,
    state.worldY,
    state.spawnProgress,
    mirrorMode,
    sectorLevel
  );
  const worldX = getCaduWorldX(roadBounds, state.side, state.edgeOffsetPx);

  let jumpArcOffsetY = 0;
  let sprite: HTMLCanvasElement | undefined;
  if (state.phase === 'jumping') {
    const t = clamp(state.jumpTimerSec / CADU_CONFIG.jumpDurationSec, 0, 1);
    jumpArcOffsetY = -Math.sin(t * Math.PI) * CADU_CONFIG.jumpArcPeakPx;
    const frameIdx = t < 0.33 ? 0 : t < 0.72 ? 1 : 2;
    sprite = jumpFrames?.[frameIdx];
  } else if (state.phase === 'entering') {
    // 2-frame walking/trotting paw & tail animation + subtle 2px hop while crossing into outer lane
    const walkIdx = Math.floor(state.animTimerSec * CADU_CONFIG.walkAnimFps) % 2;
    jumpArcOffsetY = walkIdx === 1 ? -2 : 0;
    sprite = sitFrames?.[walkIdx];
  } else {
    // Sitting / taunting in lane or sitting back on curb wagging tail after acrobatic dodge
    const sitIdx = Math.floor(state.animTimerSec * CADU_CONFIG.sitAnimFps) % 2;
    sprite = sitFrames?.[sitIdx];
  }

  const drawCenterX = Math.round(worldX);
  const drawGroundY = Math.round(screenY);
  const drawSpriteY = Math.round(screenY + jumpArcOffsetY);

  ctx.save();
  ctx.imageSmoothingEnabled = false;

  // 1. Dark elliptical drop shadow on the asphalt + subtle warm rim for instant readability on all tracks
  ctx.fillStyle = 'rgba(5, 7, 12, 0.68)';
  ctx.beginPath();
  ctx.ellipse(drawCenterX, drawGroundY + 10, 11, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(254, 215, 170, 0.24)';
  ctx.beginPath();
  ctx.ellipse(drawCenterX, drawGroundY + 9, 9, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Soft invincibility / respect reward aura glow
  if (state.glowTimerSec > 0) {
    const glowProgress = clamp(state.glowTimerSec / CADU_CONFIG.emojiDurationSec, 0, 1);
    const pulse = 0.75 + 0.25 * Math.sin(state.animTimerSec * 18);
    const alpha = clamp(glowProgress * 0.62 * pulse, 0, 0.72);
    const radius = state.emojiKind === 'karma' ? 19 : 18;
    ctx.fillStyle =
      state.emojiKind === 'karma'
        ? `rgba(251, 191, 36, ${alpha.toFixed(3)})`
        : `rgba(74, 222, 128, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(drawCenterX, drawSpriteY, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle =
      state.emojiKind === 'karma'
        ? `rgba(254, 240, 138, ${Math.min(1, alpha * 1.4).toFixed(3)})`
        : `rgba(250, 204, 21, ${Math.min(1, alpha * 1.4).toFixed(3)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(drawCenterX, drawSpriteY, radius - 1.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 3. 24x26 pixel-art orange cat sprite (flipped horizontally when on right lane so he faces toward road center)
  if (sprite) {
    if (state.side === 1) {
      ctx.save();
      ctx.translate(drawCenterX, drawSpriteY);
      ctx.scale(-1, 1);
      ctx.drawImage(
        sprite,
        Math.round(-sprite.width / 2),
        Math.round(-sprite.height / 2)
      );
      ctx.restore();
    } else {
      ctx.drawImage(
        sprite,
        Math.round(drawCenterX - sprite.width / 2),
        Math.round(drawSpriteY - sprite.height / 2)
      );
    }
  } else {
    ctx.fillStyle = '#090b10';
    ctx.fillRect(drawCenterX - 11, drawSpriteY - 12, 22, 24);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(drawCenterX - 9, drawSpriteY - 10, 18, 20);
    ctx.fillStyle = '#fff7ed';
    ctx.fillRect(drawCenterX - 4, drawSpriteY + 2, 8, 7);
  }

  // 4. Floating large "😸" emoji ONLY (zero text, world space above Cadu)
  if (state.emojiTimerSec > 0 && state.emojiKind !== 'none') {
    const elapsed = CADU_CONFIG.emojiDurationSec - state.emojiTimerSec;
    const progress = clamp(elapsed / CADU_CONFIG.emojiDurationSec, 0, 1);
    const riseY = Math.round(progress * CADU_CONFIG.emojiRisePx);
    const fadeAlpha = progress < 0.72 ? 1 : clamp(1 - (progress - 0.72) / 0.28, 0, 1);
    const emojiX = clamp(drawCenterX, 22, CANVAS_W - 22);
    const emojiY = Math.round(drawGroundY - 18 - riseY);

    ctx.save();
    ctx.globalAlpha = fadeAlpha;
    ctx.font = '26px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('😸', emojiX, emojiY);
    ctx.restore();
  }

  // 5. Optional debug hitbox & reward zone visualization (off by default: CADU_DEBUG = false)
  if (CADU_DEBUG) {
    const hb = getCaduHitbox(worldX, screenY);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(hb.x - hb.width / 2),
      Math.round(hb.y - hb.height / 2),
      Math.round(hb.width),
      Math.round(hb.height)
    );

    const innerEdge =
      state.side === -1
        ? hb.x + hb.width / 2 + CADU_CONFIG.rewardMinLateralPx
        : hb.x - hb.width / 2 - CADU_CONFIG.rewardMaxLateralPx;
    const bandWidth = CADU_CONFIG.rewardMaxLateralPx - CADU_CONFIG.rewardMinLateralPx;
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.75)';
    ctx.strokeRect(Math.round(innerEdge), Math.round(hb.y - 14), Math.round(bandWidth), 28);
  }

  ctx.restore();
}
