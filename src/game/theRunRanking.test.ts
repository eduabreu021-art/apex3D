import assert from 'node:assert/strict';
import test from 'node:test';
import { runSaveMigrationV5TheRun } from './saveMigration';
import { STAGE_ORDER } from './stages';
import {
  applyCareerStatsDelta,
  createEmptyCareerStats,
  loadCareerStats,
  resetCareerStats,
  sanitizeCareerStats,
  StorageLike,
} from './stats';
import {
  applyCampaignVictoryRank,
  calculateCampaignRankFromWonStages,
  calculateInitialCampaignRankFromProgress,
  createTheRunRaceState,
  evaluateTheRunCampaignFinish,
  formatSplitDeltaSec,
  getCampaignTrackRankSpec,
  getCampaignTrackRankSpecByIndex,
  getTheRunTelemetrySnapshot,
  isTheRunCampaignMode,
  stepTheRunRaceState,
  THE_RUN_CAMPAIGN_RANK_TABLE,
  THE_RUN_CP1_PROGRESS,
  THE_RUN_CP2_PROGRESS,
  THE_RUN_FINAL_RANK,
  THE_RUN_INITIAL_RANK,
  THE_RUN_TOTAL_OVERTAKES,
} from './theRunRanking';
import {
  CAMPAIGN_UNLOCK_STORAGE_KEY,
  CAREER_STATS_STORAGE_KEY,
  HIGH_SCORE_STORAGE_KEY,
  SAVE_THE_RUN_V5_KEY,
  StageId,
  UNLOCKS_STORAGE_KEY,
} from './types';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('Exact #100 -> #1 ranking mapping across all 25 Campaign tracks totals 99 overtakes', () => {
  assert.equal(THE_RUN_CAMPAIGN_RANK_TABLE.length, 25);
  assert.equal(STAGE_ORDER.length, 25);

  let totalRivals = 0;

  for (let i = 0; i < 25; i++) {
    const spec = getCampaignTrackRankSpecByIndex(i);
    const byStage = getCampaignTrackRankSpec(STAGE_ORDER[i]);
    assert.deepEqual(spec, byStage);
    assert.equal(spec.index, i);
    assert.equal(spec.stageId, STAGE_ORDER[i]);
    assert.ok(spec.targetTimeMs >= 90000, `Stage ${spec.stageId} targetTimeMs must be realistic`);

    if (i < 24) {
      assert.equal(spec.rivalsCount, 4, `Stage ${spec.stageId} must have 4 rivals`);
      assert.equal(spec.rankStart, 100 - i * 4);
      assert.equal(spec.rankTarget, 100 - (i + 1) * 4);
    } else {
      // Stage 25 (Act V Finale): #4 -> #3 -> #2 -> #1 APEX (3 podium rivals)
      assert.equal(spec.rivalsCount, 3);
      assert.equal(spec.rankStart, 4);
      assert.equal(spec.rankTarget, 1);
    }

    assert.equal(spec.rankStart - spec.rankTarget, spec.rivalsCount);
    totalRivals += spec.rivalsCount;

    if (i > 0) {
      const prev = getCampaignTrackRankSpecByIndex(i - 1);
      assert.equal(
        prev.rankTarget,
        spec.rankStart,
        `Track ${i} rankTarget (${prev.rankTarget}) must match Track ${i + 1} rankStart (${spec.rankStart})`
      );
    }
  }

  assert.equal(THE_RUN_CAMPAIGN_RANK_TABLE[0].rankStart, THE_RUN_INITIAL_RANK);
  assert.equal(THE_RUN_CAMPAIGN_RANK_TABLE[0].rankTarget, 96);
  assert.equal(THE_RUN_CAMPAIGN_RANK_TABLE[23].rankStart, 8);
  assert.equal(THE_RUN_CAMPAIGN_RANK_TABLE[23].rankTarget, 4);
  assert.equal(THE_RUN_CAMPAIGN_RANK_TABLE[24].rankStart, 4);
  assert.equal(THE_RUN_CAMPAIGN_RANK_TABLE[24].rankTarget, THE_RUN_FINAL_RANK);
  assert.equal(totalRivals, THE_RUN_TOTAL_OVERTAKES);
});

test('Special Duels (5 bonus tracks) and non-Campaign modes do NOT use #100 -> #1 ranking', () => {
  assert.equal(isTheRunCampaignMode('arcade', false), true);
  assert.equal(isTheRunCampaignMode('arcade', true), false);
  assert.equal(isTheRunCampaignMode('takedown', false), false);
  assert.equal(isTheRunCampaignMode('endless', false), false);
  assert.equal(isTheRunCampaignMode('time_attack', false), false);
});

test('Live liveRank drops -1 per overtake with rankPassEvent and rises +1 when re-overtaken', () => {
  // Stage 10 has rankStart = 64, rankTarget = 60, rivalsCount = 4
  const state = createTheRunRaceState(10, 10000, 100000);
  assert.equal(state.rankStart, 64);
  assert.equal(state.rankTarget, 60);
  assert.equal(state.rivalsTotal, 4);
  assert.equal(state.liveRank, 64);

  // At t=0, player at 0m is behind all 4 rivals
  const step0 = stepTheRunRaceState(state, {
    progress: 0,
    distanceMeters: 0,
    raceTimeMs: 0,
    dtSec: 0.016,
  });
  assert.equal(step0.liveRank, 64);
  assert.equal(step0.rivalsOvertaken, 0);
  assert.equal(step0.rankPassEvent, null);

  // Player overtakes Rival 0 (rank #63) at 20s (Rival 0 starts at 600m, speed = 9400/114 = 82.46 m/s -> ~2249m)
  const rival0DistAt20s = state.rivals[0].startDistanceMeters + state.rivals[0].speedMps * 20;
  const step1 = stepTheRunRaceState(state, {
    progress: (rival0DistAt20s + 30) / 10000,
    distanceMeters: rival0DistAt20s + 30,
    raceTimeMs: 20000,
    dtSec: 0.016,
  });
  assert.equal(step1.liveRank, 63);
  assert.equal(step1.rivalsOvertaken, 1);
  assert.ok(step1.rankPassEvent);
  assert.equal(step1.rankPassEvent.fromRank, 64);
  assert.equal(step1.rankPassEvent.toRank, 63);

  // Player stalls/crashes at 26s while Rival 0 keeps moving and retakes the lead
  const stepRetaken = stepTheRunRaceState(state, {
    progress: (rival0DistAt20s + 50) / 10000,
    distanceMeters: rival0DistAt20s + 50,
    raceTimeMs: 26000,
    dtSec: 0.5,
  });
  assert.equal(stepRetaken.liveRank, 64);
  assert.equal(stepRetaken.rivalsOvertaken, 0);
  assert.equal(stepRetaken.rankPassEvent, null, 'Losing a rank must NOT emit rankPassEvent');

  // Player hits Nitro and overtakes Rival 0 again -> liveRank drops back to 63 and emits fresh rankPassEvent
  const rival0DistAt30s = state.rivals[0].startDistanceMeters + state.rivals[0].speedMps * 30;
  const stepRePass = stepTheRunRaceState(state, {
    progress: (rival0DistAt30s + 20) / 10000,
    distanceMeters: rival0DistAt30s + 20,
    raceTimeMs: 30000,
    dtSec: 0.016,
  });
  assert.equal(stepRePass.liveRank, 63);
  assert.ok(stepRePass.rankPassEvent);
  assert.equal(stepRePass.rankPassEvent.fromRank, 64);
  assert.equal(stepRePass.rankPassEvent.toRank, 63);
  assert.ok(stepRePass.rankPassEvent.id > step1.rankPassEvent.id);

  // Player overtakes all 4 rivals before finish (94s <= 98s lead rival finish)
  const stepFinish = stepTheRunRaceState(state, {
    progress: 1,
    distanceMeters: 10000,
    raceTimeMs: 94000,
    dtSec: 0.016,
  });
  assert.equal(stepFinish.liveRank, 60);
  assert.equal(stepFinish.rivalsOvertaken, 4);
});

test('Checkpoints at 33% (CP1) and 66% (CP2) compute exact deltaMs splits without ending race early', () => {
  const targetTimeMs = 100000; // 100s -> CP1 expected 33,000ms, CP2 expected 66,000ms
  const state = createTheRunRaceState(1, 10000, targetTimeMs);

  // Before 33%: no split yet
  const pre = stepTheRunRaceState(state, {
    progress: 0.32,
    distanceMeters: 3200,
    raceTimeMs: 30000,
    dtSec: 0.016,
  });
  assert.equal(pre.newSplit, null);
  assert.equal(getTheRunTelemetrySnapshot(state, 100).lastSplit, null);

  // Cross 33% ahead of pace: 31,600ms vs 33,000ms => deltaMs = -1400ms (-1.4s)
  const cp1 = stepTheRunRaceState(state, {
    progress: THE_RUN_CP1_PROGRESS,
    distanceMeters: 3300,
    raceTimeMs: 31600,
    dtSec: 0.016,
  });
  assert.ok(cp1.newSplit);
  assert.equal(cp1.newSplit.cp, 1);
  assert.equal(cp1.newSplit.deltaMs, -1400);
  assert.equal(formatSplitDeltaSec(cp1.newSplit.deltaMs), '-1.4s');
  const snapAfterCp1 = getTheRunTelemetrySnapshot(state, 100);
  assert.equal(snapAfterCp1.lastSplit?.cp, 1);
  assert.equal(snapAfterCp1.lastSplit?.deltaMs, -1400);
  assert.equal(snapAfterCp1.splitFlashActive, true);

  // CP1 does not fire a second time at 40% and flash expires after >1.25s
  const mid = stepTheRunRaceState(state, {
    progress: 0.4,
    distanceMeters: 4000,
    raceTimeMs: 41000,
    dtSec: 1.4,
  });
  assert.equal(mid.newSplit, null);
  assert.equal(getTheRunTelemetrySnapshot(state, 100).splitFlashActive, false);

  // Cross 66% behind pace: 66,900ms vs 66,000ms => deltaMs = +900ms (+0.9s)
  const cp2 = stepTheRunRaceState(state, {
    progress: THE_RUN_CP2_PROGRESS,
    distanceMeters: 6600,
    raceTimeMs: 66900,
    dtSec: 0.016,
  });
  assert.ok(cp2.newSplit);
  assert.equal(cp2.newSplit.cp, 2);
  assert.equal(cp2.newSplit.deltaMs, 900);
  assert.equal(formatSplitDeltaSec(cp2.newSplit.deltaMs), '+0.9s');

  // Telemetry snapshot exposes all required fields cleanly
  const snap = getTheRunTelemetrySnapshot(state, 96);
  assert.equal(snap.campaignRank, 96);
  assert.equal(snap.rankStart, 100);
  assert.equal(snap.rankTarget, 96);
  assert.equal(snap.rivalsTotal, 4);
  assert.equal(snap.lastSplit?.cp, 2);
  assert.equal(snap.lastSplit?.deltaMs, 900);
  assert.equal(snap.splitFlashActive, true);
  assert.equal(snap.checkpointSplits?.length, 2);
});

test('Campaign win condition requires BOTH raceTimeMs <= targetTimeMs AND liveRank <= rankTarget', () => {
  // Pass: on time AND all rivals overtaken
  assert.equal(
    evaluateTheRunCampaignFinish({
      hp: 100,
      raceTimeMs: 125000,
      targetTimeMs: 130000,
      liveRank: 96,
      rankTarget: 96,
    }),
    'pass'
  );

  // Exact boundary pass
  assert.equal(
    evaluateTheRunCampaignFinish({
      hp: 1,
      raceTimeMs: 130000,
      targetTimeMs: 130000,
      liveRank: 1,
      rankTarget: 1,
    }),
    'pass'
  );

  // Fail time_missed: over targetTimeMs even if all rivals overtaken
  assert.equal(
    evaluateTheRunCampaignFinish({
      hp: 100,
      raceTimeMs: 130001,
      targetTimeMs: 130000,
      liveRank: 96,
      rankTarget: 96,
    }),
    'time_missed'
  );

  // Fail position_missed: within targetTimeMs but 1 rival still ahead
  assert.equal(
    evaluateTheRunCampaignFinish({
      hp: 100,
      raceTimeMs: 128000,
      targetTimeMs: 130000,
      liveRank: 97,
      rankTarget: 96,
    }),
    'position_missed'
  );

  // Fail wrecked when HP <= 0
  assert.equal(
    evaluateTheRunCampaignFinish({
      hp: 0,
      raceTimeMs: 120000,
      targetTimeMs: 130000,
      liveRank: 96,
      rankTarget: 96,
    }),
    'wrecked'
  );

  // Realistic end-of-race check: finishing at 99% of targetTimeMs (behind 98% lead rival) leaves liveRank > rankTarget
  const state = createTheRunRaceState(1, 10000, 100000);
  stepTheRunRaceState(state, { progress: 1, distanceMeters: 10000, raceTimeMs: 99000, dtSec: 0.016 });
  assert.equal(state.liveRank, 97);
  assert.equal(
    evaluateTheRunCampaignFinish({
      hp: 100,
      raceTimeMs: 99000,
      targetTimeMs: state.targetTimeMs,
      liveRank: state.liveRank,
      rankTarget: state.rankTarget,
    }),
    'position_missed'
  );
});

test('campaignRank updates monotonically on Campaign wins and never regresses on replay', () => {
  assert.equal(applyCampaignVictoryRank(100, 1), 96);
  assert.equal(applyCampaignVictoryRank(96, 2), 92);
  assert.equal(applyCampaignVictoryRank(80, 1), 80, 'Replaying Stage 1 must not worsen rank #80');
  assert.equal(applyCampaignVictoryRank(4, 25), 1);
  assert.equal(applyCampaignVictoryRank(1, 25), 1);

  let stats = createEmptyCareerStats();
  assert.equal(stats.campaignRank, 100);

  stats = applyCareerStatsDelta(stats, {
    campaignStageResult: {
      stageId: 1,
      won: true,
      completedGoalIds: ['s01_finas'],
      position: 1,
      timeSec: 120,
    },
  });
  assert.equal(stats.campaignRank, 96);

  // Loss on Stage 2 does not advance rank
  stats = applyCareerStatsDelta(stats, {
    campaignStageResult: {
      stageId: 2,
      won: false,
      completedGoalIds: [],
      position: 2,
      timeSec: 155,
    },
  });
  assert.equal(stats.campaignRank, 96);

  // Winning Stage 25 reaches #1 APEX
  stats = applyCareerStatsDelta(stats, {
    campaignStageResult: {
      stageId: 25,
      won: true,
      completedGoalIds: [],
      position: 1,
      timeSec: 150,
    },
  });
  assert.equal(stats.campaignRank, 1);

  const reset = resetCareerStats(createMemoryStorage());
  assert.equal(reset.campaignRank, 100);
});

test('Save migration computes initial campaignRank from already-won Campaign tracks safely and idempotently', () => {
  assert.equal(calculateCampaignRankFromWonStages([]), 100);
  assert.equal(calculateCampaignRankFromWonStages([1, 2, 3, 4, 5]), 80);
  assert.equal(calculateCampaignRankFromWonStages(STAGE_ORDER.slice(0, 24) as StageId[]), 4);
  assert.equal(calculateCampaignRankFromWonStages(STAGE_ORDER), 1);

  // Sanitize existing save missing campaignRank derives from campaignMastery
  const sanitized = sanitizeCareerStats({
    highScore: 99000,
    campaignMastery: {
      1: { won: true, completedGoalIds: ['s01_finas'] },
      2: { won: true, completedGoalIds: [] },
      3: { won: true, completedGoalIds: [] },
    },
  });
  assert.equal(sanitized.campaignRank, 88);
  assert.equal(sanitized.highScore, 99000);

  // Full storage migration V5 combining campaignMastery + unlocks.clearedStages + unlockedCampaignStage
  const store = createMemoryStorage({
    [HIGH_SCORE_STORAGE_KEY]: '320000',
    [CAMPAIGN_UNLOCK_STORAGE_KEY]: '6', // Stages 1..5 unlocked/cleared
    [CAREER_STATS_STORAGE_KEY]: JSON.stringify({
      highScore: 320000,
      maxSpeedKmh: 440,
      totalDistanceKm: 42.5,
      campaignMastery: {
        1: { won: true, completedGoalIds: ['s01_finas'] },
        2: { won: true, completedGoalIds: [] },
      },
    }),
    [UNLOCKS_STORAGE_KEY]: JSON.stringify({
      unlockedCars: ['blackbird_v8'],
      clearedStages: [1, 2, 3, 4, 5],
      clearedBonusTracks: ['b1'],
      unlockedBonusTracks: ['b1'],
    }),
  });

  const firstRun = runSaveMigrationV5TheRun(store);
  assert.equal(firstRun.migrated, true);
  assert.equal(firstRun.campaignRank, 80); // After winning 5 tracks (5 * 4 = 20 overtakes => #80)
  assert.equal(store.getItem(SAVE_THE_RUN_V5_KEY), '1');

  const loaded = loadCareerStats(store);
  assert.equal(loaded.campaignRank, 80);
  assert.equal(loaded.highScore, 320000);
  assert.equal(loaded.maxSpeedKmh, 440);
  assert.equal(loaded.campaignMastery?.[1]?.won, true);

  // Existing cars/unlocks untouched
  const unlocksAfter = JSON.parse(store.getItem(UNLOCKS_STORAGE_KEY)!);
  assert.deepEqual(unlocksAfter.unlockedCars, ['blackbird_v8']);
  assert.deepEqual(unlocksAfter.clearedBonusTracks, ['b1']);

  // Second run is strictly idempotent
  const secondRun = runSaveMigrationV5TheRun(store);
  assert.equal(secondRun.migrated, false);
  assert.equal(secondRun.campaignRank, 80);

  // Helper check: existingRank better than derived is preserved
  assert.equal(
    calculateInitialCampaignRankFromProgress({
      clearedStages: [1, 2],
      existingRank: 60,
    }),
    60
  );
});
