import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyRaceRewardToEconomy,
  calculateDuplicateRewardScrap,
  calculateRaceReward,
  computeEffectiveCarStats,
  createEmptyEconomyState,
  dismantlePartForScrap,
  equipPartOnCar,
  evaluateActiveSetBonuses,
  getEquippedPartsForCar,
  getOwnedPartLevel,
  getPartDismantleScrap,
  getPartNextUpgradeCost,
  makePartId,
  mergeRewardBreakdowns,
  migrateEconomySave,
  PART_BY_ID,
  PART_CATALOG,
  PART_FAMILIES,
  PART_SLOTS,
  purchaseOrUpgradePart,
  runEconomySaveMigration,
  unequipPartSlotOnCar,
} from './economy';
import { ALL_CARS, BONUS_TRACKS, CAR_SPECS, STAGES } from './stages';
import { CAMPAIGN_UNLOCK_STORAGE_KEY, ECONOMY_STORAGE_KEY, RaceTelemetry } from './types';

function createBaseTelemetry(overrides: Partial<RaceTelemetry> = {}): RaceTelemetry {
  return {
    position: 1,
    raceTimeMs: 42000,
    cleanNearMisses: 0,
    extremeNearMisses: 0,
    slipstreamSeconds: 0,
    slingshots: 0,
    policeTakedowns: 0,
    cleanJumps: 0,
    maxStarsSurvived: 2,
    score: 25000,
    ...overrides,
  };
}

test('Part catalog defines 4 shared slots and 3 distinct families (12 total parts)', () => {
  assert.equal(PART_SLOTS.length, 4);
  assert.equal(PART_FAMILIES.length, 3);
  assert.equal(PART_CATALOG.length, 12);

  for (const slotMeta of PART_SLOTS) {
    for (const familyMeta of PART_FAMILIES) {
      const id = makePartId(slotMeta.slot, familyMeta.family);
      const spec = PART_BY_ID[id];
      assert.ok(spec, `Missing part spec for ${id}`);
      assert.equal(spec.slot, slotMeta.slot);
      assert.equal(spec.family, familyMeta.family);
      assert.equal(spec.costsByLevel.length, 3);
      assert.equal(spec.dismantleScrapByLevel.length, 3);
      assert.equal(spec.modifiersByLevel.length, 3);
    }
  }
});

test('Legacy save migration grants proportional welcome CR$ and Scrap only when fields are missing', () => {
  // Brand new player (stage 1, 0 clears, 0 score) -> starts at 0 CR$ and 0 Scrap
  const freshMigration = migrateEconomySave(null, {
    unlockedCampaignStage: 1,
    clearedStagesCount: 0,
    clearedBonusCount: 0,
    goalsCompletedCount: 0,
    takedowns: 0,
    highScore: 0,
    totalDistanceKm: 0,
  });
  assert.equal(freshMigration.state.credits, 0);
  assert.equal(freshMigration.state.scrap, 0);
  assert.equal(freshMigration.state.migratedWelcomeGranted, false);

  // Veteran legacy player with progress and undefined economy save -> receives proportional welcome balance
  const veteranMigration = migrateEconomySave(null, {
    unlockedCampaignStage: 12,
    clearedStagesCount: 11,
    clearedBonusCount: 2,
    goalsCompletedCount: 6,
    takedowns: 22,
    highScore: 180000,
    totalDistanceKm: 95,
    awardedGoalIds: ['s1_g0', 's1_g1', 's2_g0'],
    awardedActChampionships: [1, 2],
  });
  assert.equal(veteranMigration.migrated, true);
  assert.ok(veteranMigration.state.credits >= 4000, `Expected substantial welcome CR$, got ${veteranMigration.state.credits}`);
  assert.ok(veteranMigration.state.scrap >= 100, `Expected substantial welcome Scrap, got ${veteranMigration.state.scrap}`);
  assert.equal(veteranMigration.state.migratedWelcomeGranted, true);
  assert.deepEqual(veteranMigration.state.awardedActChampionships, [1, 2]);

  // Re-running migration on already migrated state is idempotent and does not double-grant
  const secondRun = migrateEconomySave(veteranMigration.state, {
    unlockedCampaignStage: 20,
    clearedStagesCount: 19,
    clearedBonusCount: 4,
    goalsCompletedCount: 12,
    takedowns: 50,
  });
  assert.equal(secondRun.migrated, false);
  assert.equal(secondRun.state.credits, veteranMigration.state.credits);
  assert.equal(secondRun.state.scrap, veteranMigration.state.scrap);
});

test('runEconomySaveMigration persists welcome balance in storage without touching existing progress keys', () => {
  const store = new Map<string, string>();
  const mockStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };

  // Seed legacy progress keys
  store.set(CAMPAIGN_UNLOCK_STORAGE_KEY, '6');

  const firstRes = runEconomySaveMigration(mockStorage);
  assert.equal(firstRes.migrated, true);
  assert.ok(firstRes.state.credits > 0);
  assert.ok(firstRes.state.scrap > 0);
  assert.equal(store.get(CAMPAIGN_UNLOCK_STORAGE_KEY), '6');

  // Modify balance and verify subsequent migration call preserves exact balance
  const rawSaved = JSON.parse(store.get(ECONOMY_STORAGE_KEY)!);
  rawSaved.credits = 12345;
  rawSaved.scrap = 67;
  store.set(ECONOMY_STORAGE_KEY, JSON.stringify(rawSaved));

  const secondRes = runEconomySaveMigration(mockStorage);
  assert.equal(secondRes.migrated, false);
  assert.equal(secondRes.state.credits, 12345);
  assert.equal(secondRes.state.scrap, 67);
});

test('calculateRaceReward scales CR$ and Scrap with Act I-V, tactical goals, act championships, and driving skills', () => {
  const act1Track = STAGES[1]; // Act 1, crMultiplier 1.0, wanted 2
  const act5Track = STAGES[25]; // Act 5, crMultiplier 2.2, wanted 5
  const bonusRioTrack = BONUS_TRACKS.b1;

  const telemetryAct1 = createBaseTelemetry({
    cleanNearMisses: 8,
    extremeNearMisses: 3,
    slingshots: 2,
    cleanJumps: 2,
    policeTakedowns: 3,
    maxStarsSurvived: 2,
  });

  const telemetryAct5 = createBaseTelemetry({
    cleanNearMisses: 8,
    extremeNearMisses: 3,
    slingshots: 2,
    cleanJumps: 2,
    policeTakedowns: 3,
    maxStarsSurvived: 5,
  });

  const act1Win = calculateRaceReward(telemetryAct1, act1Track, {
    mode: 'arcade',
    didFinish: true,
    didWin: true,
    newlyCompletedGoalIds: ['s1_g0'],
    repeatedGoalIds: [],
    actChampionshipJustCompleted: false,
  });

  const act5WinRepeatGoal = calculateRaceReward(telemetryAct5, act5Track, {
    mode: 'arcade',
    didFinish: true,
    didWin: true,
    newlyCompletedGoalIds: [],
    repeatedGoalIds: ['s25_g0'],
    actChampionshipJustCompleted: true,
  });

  // Act 5 base + victory CR$ must exceed Act 1 base + victory CR$
  assert.ok(act5WinRepeatGoal.credits.baseCompletion > act1Win.credits.baseCompletion);
  assert.ok(act5WinRepeatGoal.credits.victoryBonus > act1Win.credits.victoryBonus);

  // First-time tactical goal pays higher CR$ than repeat tactical goal on the same track
  const act1RepeatGoal = calculateRaceReward(telemetryAct1, act1Track, {
    mode: 'arcade',
    didFinish: true,
    didWin: true,
    newlyCompletedGoalIds: [],
    repeatedGoalIds: ['s1_g0'],
  });
  assert.ok(act1Win.credits.tacticalGoalsFirstTime > act1RepeatGoal.credits.tacticalGoalsRepeat);

  // Act 5 5/5 championship grants extra CR$ and Scrap
  assert.ok(act5WinRepeatGoal.credits.actChampionship > 0);
  assert.ok(act5WinRepeatGoal.scrap.actChampionship > 0);

  // Driving skill CR$ breakdown
  assert.equal(act1Win.credits.drivingSkill, 8 * 30 + 3 * 65 + 2 * 55 + 2 * 75);

  // Scrap breakdown: takedowns, high-wanted survival (Act 5 is 5★), clean jumps
  assert.equal(act1Win.scrap.policeTakedowns, 3 * 8);
  assert.equal(act1Win.scrap.cleanJumps, 2 * 4);
  assert.equal(act1Win.scrap.highStarsSurvival, 0); // 2★
  assert.equal(act5WinRepeatGoal.scrap.highStarsSurvival, 42); // 5★

  // Special / duplicate reward conversion to Scrap
  const dupScrap = calculateDuplicateRewardScrap('legendary') + calculateDuplicateRewardScrap('special');
  const specialClear = calculateRaceReward(telemetryAct1, bonusRioTrack, {
    mode: 'time_attack',
    didFinish: true,
    didWin: true,
    isNewTimeAttackRecord: true,
    beatTimeAttackGhost: true,
    duplicateUnlockScrap: dupScrap,
  });
  assert.equal(specialClear.scrap.specialBonus, dupScrap);

  // Sum integrity
  assert.equal(
    act5WinRepeatGoal.credits.total,
    act5WinRepeatGoal.credits.baseCompletion +
      act5WinRepeatGoal.credits.victoryBonus +
      act5WinRepeatGoal.credits.tacticalGoalsFirstTime +
      act5WinRepeatGoal.credits.tacticalGoalsRepeat +
      act5WinRepeatGoal.credits.actChampionship +
      act5WinRepeatGoal.credits.drivingSkill
  );
  assert.equal(
    act5WinRepeatGoal.scrap.total,
    act5WinRepeatGoal.scrap.policeTakedowns +
      act5WinRepeatGoal.scrap.highStarsSurvival +
      act5WinRepeatGoal.scrap.cleanJumps +
      act5WinRepeatGoal.scrap.actChampionship +
      act5WinRepeatGoal.scrap.specialBonus
  );

  // Apply and merge breakdown
  let econ = createEmptyEconomyState();
  econ.credits = 1000;
  econ.scrap = 10;
  econ = applyRaceRewardToEconomy(econ, act1Win, {
    newlyAwardedGoalIds: ['s1_g0'],
  });
  assert.equal(econ.credits, 1000 + act1Win.credits.total);
  assert.equal(econ.scrap, 10 + act1Win.scrap.total);
  assert.ok(econ.awardedFirstTimeGoals.includes('s1_g0'));

  const merged = mergeRewardBreakdowns(act1Win, act5WinRepeatGoal);
  assert.equal(merged.credits.total, act1Win.credits.total + act5WinRepeatGoal.credits.total);
  assert.equal(merged.scrap.total, act1Win.scrap.total + act5WinRepeatGoal.scrap.total);
});

test('Shared part inventory supports Lv.1 -> Lv.3 upgrades, multi-car equipping, and dismantling', () => {
  let state = createEmptyEconomyState();
  state.credits = 20000;
  state.scrap = 200;
  const secondCarId = ALL_CARS[1].id;

  // Buy engine_apex Lv.1
  const costLv1 = getPartNextUpgradeCost('engine_apex', getOwnedPartLevel(state, 'engine_apex'));
  assert.ok(costLv1);

  const buy1 = purchaseOrUpgradePart(state, 'engine_apex');
  assert.equal(buy1.ok, true);
  state = buy1.state;
  assert.equal(getOwnedPartLevel(state, 'engine_apex'), 1);
  assert.equal(state.credits, 20000 - costLv1.credits);
  assert.equal(state.scrap, 200 - costLv1.scrap);

  // Upgrade engine_apex to Lv.2 and Lv.3
  const buy2 = purchaseOrUpgradePart(state, 'engine_apex');
  assert.equal(buy2.ok, true);
  state = buy2.state;
  assert.equal(getOwnedPartLevel(state, 'engine_apex'), 2);

  const buy3 = purchaseOrUpgradePart(state, 'engine_apex');
  assert.equal(buy3.ok, true);
  state = buy3.state;
  assert.equal(getOwnedPartLevel(state, 'engine_apex'), 3);

  // Cannot upgrade past Lv.3
  assert.equal(getPartNextUpgradeCost('engine_apex', getOwnedPartLevel(state, 'engine_apex')), null);
  const buy4 = purchaseOrUpgradePart(state, 'engine_apex');
  assert.equal(buy4.ok, false);
  assert.equal(buy4.reason, 'max_level');

  // Shared inventory: equip the same engine_apex part on two different cars
  const eqCar1 = equipPartOnCar(state, 'apex_gt96', 'engine', 'apex');
  assert.equal(eqCar1.ok, true);
  state = eqCar1.state;

  const eqCar2 = equipPartOnCar(state, secondCarId, 'engine', 'apex');
  assert.equal(eqCar2.ok, true);
  state = eqCar2.state;

  assert.equal(getEquippedPartsForCar(state, 'apex_gt96')[0]?.id, 'engine_apex');
  assert.equal(getEquippedPartsForCar(state, 'apex_gt96')[0]?.level, 3);
  assert.equal(getEquippedPartsForCar(state, secondCarId)[0]?.id, 'engine_apex');
  assert.equal(getEquippedPartsForCar(state, secondCarId)[0]?.level, 3);

  // Unequip from car 1 leaves car 2 equipped
  state = unequipPartSlotOnCar(state, 'apex_gt96', 'engine');
  assert.equal(getEquippedPartsForCar(state, 'apex_gt96').length, 0);
  assert.equal(getEquippedPartsForCar(state, secondCarId).length, 1);

  // Dismantle steps down Lv.3 -> Lv.2 -> Lv.1 -> 0 and refunds Scrap at each step; when reaching 0 it unequips from remaining cars
  const scrapRefundLv3 = getPartDismantleScrap('engine_apex', 3);
  assert.ok(scrapRefundLv3 > 0);
  const creditsBeforeDismantle = state.credits;
  const scrapBeforeDismantle = state.scrap;

  const dis3 = dismantlePartForScrap(state, 'engine_apex');
  assert.equal(dis3.ok, true);
  assert.equal(dis3.newLevel, 2);
  state = dis3.state;
  assert.equal(state.credits, creditsBeforeDismantle);
  assert.equal(state.scrap, scrapBeforeDismantle + scrapRefundLv3);

  const dis2 = dismantlePartForScrap(state, 'engine_apex');
  state = dis2.state;
  assert.equal(dis2.newLevel, 1);

  const dis1 = dismantlePartForScrap(state, 'engine_apex');
  state = dis1.state;
  assert.equal(dis1.newLevel, 0);
  assert.equal(getOwnedPartLevel(state, 'engine_apex'), 0);
  assert.equal(getEquippedPartsForCar(state, secondCarId).length, 0);
});

test('Set Bonus activates Tier 1 at 2/4 parts and Tier 2 Max Bonus at 4/4 parts', () => {
  // 2/4 APEX + 2/4 DRIFT -> two active Tier 1 set bonuses
  const mixedEquipped = [
    { id: 'engine_apex' as const, slot: 'engine' as const, family: 'apex' as const, level: 2 as const },
    { id: 'nitro_apex' as const, slot: 'nitro' as const, family: 'apex' as const, level: 2 as const },
    { id: 'chassis_drift' as const, slot: 'chassis' as const, family: 'drift' as const, level: 2 as const },
    { id: 'armor_drift' as const, slot: 'armor' as const, family: 'drift' as const, level: 2 as const },
  ];
  const mixedSets = evaluateActiveSetBonuses(mixedEquipped);
  assert.equal(mixedSets.length, 2);
  assert.equal(mixedSets[0].family, 'apex');
  assert.equal(mixedSets[0].tier, 1);
  assert.equal(mixedSets[0].count, 2);
  assert.equal(mixedSets[1].family, 'drift');
  assert.equal(mixedSets[1].tier, 1);
  assert.equal(mixedSets[1].count, 2);

  // 4/4 INTERCEPTOR -> single Tier 2 Max Bonus
  const fullInterceptor = [
    { id: 'engine_interceptor' as const, slot: 'engine' as const, family: 'interceptor' as const, level: 3 as const },
    { id: 'chassis_interceptor' as const, slot: 'chassis' as const, family: 'interceptor' as const, level: 3 as const },
    { id: 'nitro_interceptor' as const, slot: 'nitro' as const, family: 'interceptor' as const, level: 3 as const },
    { id: 'armor_interceptor' as const, slot: 'armor' as const, family: 'interceptor' as const, level: 3 as const },
  ];
  const fullSets = evaluateActiveSetBonuses(fullInterceptor);
  assert.equal(fullSets.length, 1);
  assert.equal(fullSets[0].family, 'interceptor');
  assert.equal(fullSets[0].tier, 2);
  assert.equal(fullSets[0].count, 4);
});

test('computeEffectiveCarStats preserves 100% identity when unequipped and applies bounded additive modifiers when equipped', () => {
  const baseCar = CAR_SPECS.apex_gt96;

  // Unequipped car: zero changes to display stats, physics profile, or gameplay modifiers
  const unequipped = computeEffectiveCarStats(baseCar, []);
  assert.deepEqual(unequipped.stats, baseCar.stats);
  assert.deepEqual(unequipped.physics, baseCar.physics);
  assert.equal(unequipped.activeSets.length, 0);
  assert.equal(unequipped.modifiers.maxHpMult, 1);
  assert.equal(unequipped.modifiers.jammerCooldownMult, 1);
  assert.equal(unequipped.modifiers.nosChargeMult, 1);

  // 4/4 APEX Lv.3 equipped: boosts top speed, acceleration, and NOS capacity/duration/recharge
  const apex4 = computeEffectiveCarStats(baseCar, [
    { id: 'engine_apex', slot: 'engine', family: 'apex', level: 3 },
    { id: 'chassis_apex', slot: 'chassis', family: 'apex', level: 3 },
    { id: 'nitro_apex', slot: 'nitro', family: 'apex', level: 3 },
    { id: 'armor_apex', slot: 'armor', family: 'apex', level: 3 },
  ]);
  assert.equal(apex4.activeSets[0]?.family, 'apex');
  assert.equal(apex4.activeSets[0]?.tier, 2);
  assert.ok(apex4.physics.topSpeedDeltaKmh > baseCar.physics.topSpeedDeltaKmh);
  assert.ok(apex4.physics.accelScale > baseCar.physics.accelScale);
  assert.ok((apex4.physics.nosSpeedBonusKmh ?? 0) > (baseCar.physics.nosSpeedBonusKmh ?? 0));
  assert.ok(apex4.physics.nosDurationMult > baseCar.physics.nosDurationMult);
  assert.ok(apex4.modifiers.slipstreamNosMult > 1.15);

  // 4/4 DRIFT Lv.3 equipped: boosts steering agility, skid recovery, and near-miss NOS recharge
  const drift4 = computeEffectiveCarStats(baseCar, [
    { id: 'engine_drift', slot: 'engine', family: 'drift', level: 3 },
    { id: 'chassis_drift', slot: 'chassis', family: 'drift', level: 3 },
    { id: 'nitro_drift', slot: 'nitro', family: 'drift', level: 3 },
    { id: 'armor_drift', slot: 'armor', family: 'drift', level: 3 },
  ]);
  assert.equal(drift4.activeSets[0]?.family, 'drift');
  assert.equal(drift4.activeSets[0]?.tier, 2);
  assert.ok(drift4.physics.steerAgilityScale > baseCar.physics.steerAgilityScale);
  assert.ok(drift4.physics.skidRecoveryScale > baseCar.physics.skidRecoveryScale);
  assert.ok(drift4.physics.nearMissNosMult > baseCar.physics.nearMissNosMult);
  assert.ok(drift4.modifiers.slingshotPowerMult > 1.15);

  // 4/4 INTERCEPTOR Lv.3 equipped: boosts takedown damage, HP, armor resistance, and reduces Jammer Pulse cooldown by >= 15%
  const interceptor4 = computeEffectiveCarStats(baseCar, [
    { id: 'engine_interceptor', slot: 'engine', family: 'interceptor', level: 3 },
    { id: 'chassis_interceptor', slot: 'chassis', family: 'interceptor', level: 3 },
    { id: 'nitro_interceptor', slot: 'nitro', family: 'interceptor', level: 3 },
    { id: 'armor_interceptor', slot: 'armor', family: 'interceptor', level: 3 },
  ]);
  assert.equal(interceptor4.activeSets[0]?.family, 'interceptor');
  assert.equal(interceptor4.activeSets[0]?.tier, 2);
  assert.ok(interceptor4.physics.takedownDamageMult > baseCar.physics.takedownDamageMult);
  assert.ok(interceptor4.physics.armorPenaltyScale < baseCar.physics.armorPenaltyScale);
  assert.ok(interceptor4.modifiers.maxHpMult >= 1.25);
  assert.ok(interceptor4.modifiers.jammerCooldownMult <= 0.85);
  assert.ok(interceptor4.modifiers.jammerRadiusMult > 1.1);

  // Verify safe ceilings across all 31 cars so no car breaks physics bounds
  for (const car of ALL_CARS) {
    const maxed = computeEffectiveCarStats(car, [
      { id: 'engine_apex', slot: 'engine', family: 'apex', level: 3 },
      { id: 'chassis_drift', slot: 'chassis', family: 'drift', level: 3 },
      { id: 'nitro_apex', slot: 'nitro', family: 'apex', level: 3 },
      { id: 'armor_interceptor', slot: 'armor', family: 'interceptor', level: 3 },
    ]);
    assert.ok(maxed.stats.speed <= 10 && maxed.stats.speed >= 1);
    assert.ok(maxed.stats.accel <= 10 && maxed.stats.accel >= 1);
    assert.ok(maxed.stats.grip <= 10 && maxed.stats.grip >= 1);
    assert.ok(maxed.stats.armor <= 10 && maxed.stats.armor >= 1);
    assert.ok(maxed.stats.impact <= 10 && maxed.stats.impact >= 1);
    assert.ok(maxed.physics.topSpeedDeltaKmh <= Math.min(82, car.physics.topSpeedDeltaKmh + 40));
    assert.ok(maxed.physics.armorPenaltyScale >= Math.max(0.50, car.physics.armorPenaltyScale * 0.72) - 0.001);
  }
});
