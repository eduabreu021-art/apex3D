import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialRaceTelemetry } from './drivingFlow';
import { runSaveMigrationV4 } from './saveMigration';
import { STAGE_ORDER, STAGES } from './stages';
import {
  applyCareerStatsDelta,
  createEmptyCareerStats,
  loadCareerStats,
  sanitizeCareerStats,
  StorageLike,
} from './stats';
import {
  CAMPAIGN_TACTICAL_SPECS,
  evaluateCampaignPrimaryObjective,
  evaluateCampaignRaceOutcome,
  evaluateCampaignTacticalGoals,
  getActChampionshipStatus,
  getTrackTacticalSpec,
} from './tacticalCampaign';
import {
  CampaignActId,
  CAMPAIGN_UNLOCK_STORAGE_KEY,
  CAREER_STATS_STORAGE_KEY,
  HIGH_SCORE_STORAGE_KEY,
  SAVE_TACTICAL_V4_KEY,
  StageId,
  UNLOCKS_STORAGE_KEY,
} from './types';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump(): Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(map.entries());
    },
  };
}

test('All 25 Campaign tracks have valid primary objective and 2 coherent tactical goals', () => {
  assert.equal(STAGE_ORDER.length, 25);

  for (const sid of STAGE_ORDER) {
    const spec = CAMPAIGN_TACTICAL_SPECS[sid];
    assert.ok(spec, `Missing tactical spec for stage ${sid}`);
    assert.equal(spec.stageId, sid);
    assert.equal(spec.goals.length, 2);
    assert.notEqual(spec.goals[0].id, spec.goals[1].id, `Duplicate goal IDs on stage ${sid}`);

    if (spec.primary.kind === 'target_time') {
      assert.ok(
        typeof spec.primary.targetTimeSec === 'number' && spec.primary.targetTimeSec > 90,
        `Stage ${sid} target_time must be realistic (>90s)`
      );
    } else {
      assert.equal(spec.primary.kind, 'finish_1st');
    }

    const stage = STAGES[sid];
    for (const g of spec.goals) {
      assert.ok(g.targetValue > 0, `Goal ${g.id} targetValue must be positive`);
      if (g.metric === 'clean_jumps') {
        assert.equal(
          Boolean(stage.hasJumpRamps),
          true,
          `Stage ${sid} (${stage.name}) requires clean_jumps without hasJumpRamps`
        );
      }
      if (g.metric === 'max_stars_survived') {
        assert.ok(
          g.targetValue <= stage.maxStars,
          `Stage ${sid} goal ${g.id} requires ${g.targetValue}★ above maxStars ${stage.maxStars}`
        );
      }
    }
  }
});

test('Primary objective & tactical goal evaluation classifies pass/missed and newlyCompleted accurately', () => {
  // Stage 1: finish_1st + 4 total_near_misses + 1 slingshot
  const winObj = evaluateCampaignPrimaryObjective(1, { position: 1, raceTimeMs: 132000 });
  assert.equal(winObj.met, true);
  const lossObj = evaluateCampaignPrimaryObjective(1, { position: 2, raceTimeMs: 118000 });
  assert.equal(lossObj.met, false);

  // Stage 3: target_time 140s
  const timePass = evaluateCampaignPrimaryObjective(3, { position: 4, raceTimeMs: 140000 });
  assert.equal(timePass.met, true);
  const timeFail = evaluateCampaignPrimaryObjective(3, { position: 1, raceTimeMs: 140100 });
  assert.equal(timeFail.met, false);

  assert.equal(
    evaluateCampaignRaceOutcome({
      mode: 'arcade',
      stageId: 1,
      hp: 100,
      telemetry: { position: 3, raceTimeMs: 120000 },
    }),
    'position_missed'
  );
  assert.equal(
    evaluateCampaignRaceOutcome({
      mode: 'arcade',
      stageId: 3,
      hp: 100,
      telemetry: { position: 1, raceTimeMs: 150000 },
    }),
    'time_missed'
  );

  const telemetry = {
    ...createInitialRaceTelemetry(2),
    cleanNearMisses: 3,
    extremeNearMisses: 1, // total = 4
    slingshots: 1,
  };
  const evaluatedFirst = evaluateCampaignTacticalGoals(1, telemetry, []);
  assert.equal(evaluatedFirst.length, 2);
  assert.equal(evaluatedFirst[0].completed, true);
  assert.equal(evaluatedFirst[0].newlyCompleted, true);
  assert.equal(evaluatedFirst[1].completed, true);
  assert.equal(evaluatedFirst[1].newlyCompleted, true);

  // Re-evaluating with s01_finas already completed only marks s01_estilingue as newlyCompleted
  const evaluatedSecond = evaluateCampaignTacticalGoals(1, telemetry, ['s01_finas']);
  assert.equal(evaluatedSecond[0].completed, true);
  assert.equal(evaluatedSecond[0].newlyCompleted, false);
  assert.equal(evaluatedSecond[1].completed, true);
  assert.equal(evaluatedSecond[1].newlyCompleted, true);
});

test('CareerStats monotonic merge & Act Championship 5/5 completion status', () => {
  let stats = createEmptyCareerStats();

  // Win stage 1 with 1 goal, position 1, 130s
  stats = applyCareerStatsDelta(stats, {
    campaignStageResult: {
      stageId: 1,
      won: true,
      completedGoalIds: ['s01_finas'],
      position: 1,
      timeSec: 130.5,
    },
  });
  assert.equal(stats.campaignMastery?.[1]?.won, true);
  assert.deepEqual(stats.campaignMastery?.[1]?.completedGoalIds, ['s01_finas']);
  assert.equal(stats.campaignMastery?.[1]?.bestPosition, 1);
  assert.equal(stats.campaignMastery?.[1]?.bestTimeSec, 130.5);

  // Subsequent loss (won: false, position 3, 125s) with second goal keeps won:true, unions goals, keeps bestPosition=1 & bestTimeSec=125
  stats = applyCareerStatsDelta(stats, {
    campaignStageResult: {
      stageId: 1,
      won: false,
      completedGoalIds: ['s01_estilingue'],
      position: 3,
      timeSec: 125.0,
    },
  });
  assert.equal(stats.campaignMastery?.[1]?.won, true);
  assert.deepEqual(stats.campaignMastery?.[1]?.completedGoalIds, ['s01_finas', 's01_estilingue']);
  assert.equal(stats.campaignMastery?.[1]?.bestPosition, 1);
  assert.equal(stats.campaignMastery?.[1]?.bestTimeSec, 125.0);

  // Sanitize drops bogus goal IDs while preserving valid ones
  const sanitized = sanitizeCareerStats({
    ...stats,
    campaignMastery: {
      1: {
        won: true,
        completedGoalIds: ['s01_finas', 'bogus_goal_id'],
        bestPosition: 1,
      },
    },
  });
  assert.deepEqual(sanitized.campaignMastery?.[1]?.completedGoalIds, ['s01_finas']);

  // Act I Championship: 4/5 won is NOT complete; 5/5 IS complete
  for (const sid of [2, 3, 4] as StageId[]) {
    stats = applyCareerStatsDelta(stats, {
      campaignStageResult: {
        stageId: sid,
        won: true,
        completedGoalIds: [],
        position: 1,
        timeSec: 120,
      },
    });
  }
  const actPartial = getActChampionshipStatus(1, stats.campaignMastery);
  assert.equal(actPartial.wonCount, 4);
  assert.equal(actPartial.totalTracks, 5);
  assert.equal(actPartial.completed, false);

  stats = applyCareerStatsDelta(stats, {
    campaignStageResult: {
      stageId: 5,
      won: true,
      completedGoalIds: [getTrackTacticalSpec(5).goals[0].id],
      position: 1,
      timeSec: 122,
    },
  });
  const actFull = getActChampionshipStatus(1, stats.campaignMastery);
  assert.equal(actFull.wonCount, 5);
  assert.equal(actFull.goalsCompleted, 3);
  assert.equal(actFull.totalGoals, 10);
  assert.equal(actFull.completed, true);

  for (const actId of [1, 2, 3, 4, 5] as const satisfies readonly CampaignActId[]) {
    const status = getActChampionshipStatus(actId, stats.campaignMastery);
    assert.equal(status.totalTracks, 5);
    assert.equal(status.totalGoals, 10);
  }
});

test('runSaveMigrationV4 safely promotes legacy cleared stages once while preserving scores and cars', () => {
  const existingStats = {
    ...createEmptyCareerStats(),
    highScore: 245000,
    trackHighScores: { '1': 42000, '2': 38000 },
  };
  const existingUnlocks = {
    unlockedCars: ['apex_gt96', 'f40_apex'],
    unlockedAchievements: ['first_takedown'],
    clearedStages: [1, 2],
    clearedBonusTracks: [],
    unlockedBonusTracks: [],
  };
  const store = createMemoryStorage({
    [HIGH_SCORE_STORAGE_KEY]: '245000',
    [CAMPAIGN_UNLOCK_STORAGE_KEY]: '4', // Stages 1, 2, 3 prior to current rank 4
    [CAREER_STATS_STORAGE_KEY]: JSON.stringify(existingStats),
    [UNLOCKS_STORAGE_KEY]: JSON.stringify(existingUnlocks),
  });

  const firstRun = runSaveMigrationV4(store);
  assert.equal(firstRun.migrated, true);
  assert.equal(firstRun.preservedWonStages, 3);
  assert.equal(store.getItem(SAVE_TACTICAL_V4_KEY), '1');
  assert.equal(store.getItem(HIGH_SCORE_STORAGE_KEY), '245000');

  const loaded = loadCareerStats(store);
  assert.equal(loaded.highScore, 245000);
  assert.equal(loaded.trackHighScores[1], 42000);
  assert.equal(loaded.campaignMastery?.[1]?.won, true);
  assert.equal(loaded.campaignMastery?.[2]?.won, true);
  assert.equal(loaded.campaignMastery?.[3]?.won, true);
  assert.equal(loaded.campaignMastery?.[4], undefined);

  // Unlocks & cars stayed untouched
  const unlocksAfter = JSON.parse(store.getItem(UNLOCKS_STORAGE_KEY)!);
  assert.deepEqual(unlocksAfter.unlockedCars, ['apex_gt96', 'f40_apex']);

  // Second run is strictly idempotent
  const secondRun = runSaveMigrationV4(store);
  assert.equal(secondRun.migrated, false);
  assert.equal(secondRun.preservedWonStages, 0);
});
