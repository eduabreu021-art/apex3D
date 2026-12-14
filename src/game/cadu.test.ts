import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CADU_CONFIG,
  canCaduSpawnAtTrackPoint,
  checkCaduRespectPass,
  computeCaduKarmaOutcome,
  computeCaduRespectReward,
  computeNextSporadicIntervalMeters,
  createInitialCaduState,
  getCaduHitbox,
  getCaduScreenY,
  getCaduWorldX,
  sweptBoxesOverlap,
} from './cadu';
import { getRoadLeftEdge, getRoadRightEdge } from './physics';
import { PLAYER_WIDTH } from './types';

test('Cadu sprite is ~1.7x larger (24x26) with accurate hitbox inside visual bounds', () => {
  const hb = getCaduHitbox(100, 200);
  assert.equal(CADU_CONFIG.spriteWidthPx, 24);
  assert.equal(CADU_CONFIG.spriteHeightPx, 26);
  assert.equal(hb.width, CADU_CONFIG.spriteWidthPx * CADU_CONFIG.hitboxScale);
  assert.equal(hb.height, CADU_CONFIG.spriteHeightPx * CADU_CONFIG.hitboxScale);
  assert.ok(hb.width < CADU_CONFIG.spriteWidthPx);
  assert.ok(hb.height < CADU_CONFIG.spriteHeightPx);
});

test('Cadu spawns ONLY in urban/coastal/suburb/port tracks and NEVER on bridges, tunnels, narrow segments, deserts, or mountains', () => {
  // Stage 1 (coast): allowed in initial urban stretch (progress 0.12), forbidden on bridgeRange [0.46, 0.60] and narrowRange [0.76, 0.85]
  assert.equal(canCaduSpawnAtTrackPoint(1, 0.12, { narrowed: false }), true);
  assert.equal(canCaduSpawnAtTrackPoint(1, 0.5, { narrowed: false }), false);
  assert.equal(canCaduSpawnAtTrackPoint(1, 0.42, { narrowed: false }), false); // bridge safety buffer
  assert.equal(canCaduSpawnAtTrackPoint(1, 0.8, { narrowed: true }), false);

  // Stage 3 (suburb), Stage 4 (neon_city), Stage 5 (Rio coast), Stage 11 (Wangan port): allowed in open stretches
  assert.equal(canCaduSpawnAtTrackPoint(3, 0.2, { narrowed: false }), true);
  assert.equal(canCaduSpawnAtTrackPoint(4, 0.2, { narrowed: false }), true);
  assert.equal(canCaduSpawnAtTrackPoint(5, 0.2, { narrowed: false }), true);
  assert.equal(canCaduSpawnAtTrackPoint(11, 0.2, { narrowed: false }), true);

  // Forbidden biomes: Stage 2 (desert), Stage 8 (final_highway), Stage 9 (rain_mountain), Stage 18 (ice_aurora), Stage 22 (tunnel), b3 (lava_canyon)
  assert.equal(canCaduSpawnAtTrackPoint(2, 0.25, { narrowed: false }), false);
  assert.equal(canCaduSpawnAtTrackPoint(8, 0.25, { narrowed: false }), false);
  assert.equal(canCaduSpawnAtTrackPoint(9, 0.25, { narrowed: false }), false);
  assert.equal(canCaduSpawnAtTrackPoint(18, 0.25, { narrowed: false }), false);
  assert.equal(canCaduSpawnAtTrackPoint(22, 0.25, { narrowed: false }), false);
  assert.equal(canCaduSpawnAtTrackPoint('b3', 0.25, { narrowed: false }), false);
});

test('Cadu sporadic interval generator produces long variable intervals between 950m and 2100m', () => {
  assert.equal(computeNextSporadicIntervalMeters(() => 0), CADU_CONFIG.sporadicMinIntervalMeters);
  assert.equal(computeNextSporadicIntervalMeters(() => 1), CADU_CONFIG.sporadicMaxIntervalMeters);
  const mid = computeNextSporadicIntervalMeters(() => 0.5);
  assert.ok(mid > CADU_CONFIG.sporadicMinIntervalMeters && mid < CADU_CONFIG.sporadicMaxIntervalMeters);
});

test('Cadu outer lane target position (including cheeky feint) stays well inside playable road limits without hitting guardrails', () => {
  const bounds = { left: 84, right: 276 };
  const playerMinX = getRoadLeftEdge(bounds, PLAYER_WIDTH); // 97
  const playerMaxX = getRoadRightEdge(bounds, PLAYER_WIDTH); // 263

  const minOffset = CADU_CONFIG.sittingEdgeOffsetPx - CADU_CONFIG.feintAmplitudePx; // 24
  const caduLeftLaneX = getCaduWorldX(bounds, -1, minOffset); // 108
  const caduRightLaneX = getCaduWorldX(bounds, 1, minOffset); // 252

  assert.ok(caduLeftLaneX > playerMinX + 8);
  assert.ok(caduRightLaneX < playerMaxX - 8);
});

test('Cadu sweptBoxesOverlap detects impact at both low speed (20 km/h) and high speed (470+ km/h)', () => {
  const lowPrevCat = getCaduHitbox(246, 250);
  const lowCurrCat = getCaduHitbox(246, 252);
  const lowPlayer = { x: 244, y: 260, width: 22, height: 36 };
  assert.equal(sweptBoxesOverlap(lowPlayer, lowPlayer, lowPrevCat, lowCurrCat), true);

  const highPrevCat = getCaduHitbox(246, 175);
  const highCurrCat = getCaduHitbox(246, 305);
  const highPlayer = { x: 246, y: 240, width: 22, height: 36 };
  assert.equal(sweptBoxesOverlap(highPlayer, highPlayer, highPrevCat, highCurrCat), true);
});

test('Cadu Instant Karma reduces speed by 40%, deals 15% non-lethal HP damage, and raises stars to mode cap', () => {
  const endlessKarma = computeCaduKarmaOutcome({
    playerHp: 20,
    playerMaxHp: 200,
    playerSpeedKmh: 300,
    mode: 'endless',
    trackIndex: 3,
  });
  assert.equal(endlessKarma.nextHp, 1);
  assert.equal(endlessKarma.nextSpeedKmh, 180);
  assert.equal(endlessKarma.nextStarLevel, 5);
  assert.equal(endlessKarma.triggersPolice, true);

  const campaignEarly = computeCaduKarmaOutcome({
    playerHp: 200,
    playerMaxHp: 200,
    playerSpeedKmh: 200,
    mode: 'arcade',
    trackIndex: 2,
  });
  assert.equal(campaignEarly.nextHp, 170);
  assert.equal(campaignEarly.nextStarLevel, 2);

  const timeAttackKarma = computeCaduKarmaOutcome({
    playerHp: 200,
    playerMaxHp: 200,
    playerSpeedKmh: 250,
    mode: 'time_attack',
    trackIndex: 5,
  });
  assert.equal(timeAttackKarma.nextStarLevel, 0);
  assert.equal(timeAttackKarma.triggersPolice, false);
});

test('Cadu Silent Respect Reward triggers when dodging nearby regardless of speed (20 km/h or 470 km/h)', () => {
  const prevCat = getCaduHitbox(246, 232);
  const currCat = getCaduHitbox(246, 245);
  const prevPlayer = { x: 205, y: 240, width: 22, height: 36 };
  const currPlayer = { x: 205, y: 240, width: 22, height: 36 };

  assert.equal(
    checkCaduRespectPass({
      prevPlayerBox: prevPlayer,
      currPlayerBox: currPlayer,
      prevCatBox: prevCat,
      currCatBox: currCat,
      playerSpeedKmh: 20,
      playerMaxSpeedKmh: 320,
    }),
    true
  );

  const reward = computeCaduRespectReward({
    playerHp: 150,
    playerMaxHp: 200,
    playerNos: 50,
  });
  assert.equal(reward.nextHp, 160);
  assert.equal(reward.nextNos, 70);
});

test('Cadu initial state schedules first urban check at ~45m', () => {
  const state = createInitialCaduState();
  assert.equal(state.phase, 'unspawned');
  assert.equal(state.nextSpawnDistanceMeters, 45);
  const screenY = getCaduScreenY(1000, 368, 800);
  assert.equal(screenY, 168);
});
