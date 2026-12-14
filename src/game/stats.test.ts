import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCareerStatsDelta,
  createEmptyCareerStats,
  formatCareerTime,
  formatPtNumber,
  LEGENDARY_CAR_TOTAL,
  loadCareerStats,
  resetCareerStats,
  saveCareerStats,
  StorageLike,
  summarizeTimeAttackRecords,
} from './stats';
import { CAREER_STATS_STORAGE_KEY } from './types';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('Career stats persist and load under exact apex96_stats key', () => {
  const store = createMemoryStorage();
  let stats = loadCareerStats(store);
  assert.equal(stats.highScore, 0);
  assert.equal(stats.legendaryCarsUnlocked, 0);

  stats = applyCareerStatsDelta(stats, {
    score: 24500,
    speedKmh: 432,
    distanceKmDelta: 12.4,
    rivalsDefeatedDelta: 2,
    nemesesDefeatedDelta: 1,
    takedownsAndPileupsDelta: 8,
    nearMissesDelta: 19,
    stageCleared: { stageId: 1, timeSec: 158.4 },
  });
  saveCareerStats(stats, store);

  const raw = store.getItem(CAREER_STATS_STORAGE_KEY);
  assert.ok(raw, 'apex96_stats key must be written in storage');

  const reloaded = loadCareerStats(store);
  assert.equal(reloaded.highScore, 24500);
  assert.equal(reloaded.maxSpeedKmh, 432);
  assert.equal(reloaded.totalDistanceKm, 12.4);
  assert.equal(reloaded.rivalsDefeated, 2);
  assert.equal(reloaded.nemesesDefeated, 1);
  assert.equal(reloaded.takedownsAndPileups, 8);
  assert.equal(reloaded.nearMisses, 19);
  assert.equal(reloaded.timeAttackBestTimes[1], 158.4);
  assert.ok(reloaded.legendaryCarsUnlocked >= 3 && reloaded.legendaryCarsUnlocked <= LEGENDARY_CAR_TOTAL);
});

test('resetCareerStats writes zeroed stats under apex96_stats', () => {
  const store = createMemoryStorage();
  const filled = applyCareerStatsDelta(createEmptyCareerStats(), {
    score: 50000,
    speedKmh: 455,
    distanceKmDelta: 30,
    rivalsDefeatedDelta: 4,
    nemesesDefeatedDelta: 2,
  });
  saveCareerStats(filled, store);
  const cleared = resetCareerStats(store);
  assert.equal(cleared.highScore, 0);
  assert.equal(cleared.maxSpeedKmh, 0);
  assert.equal(cleared.totalDistanceKm, 0);
  assert.equal(cleared.legendaryCarsUnlocked, 0);

  const reloaded = loadCareerStats(store);
  assert.equal(reloaded.highScore, 0);
  assert.equal(reloaded.rivalsDefeated, 0);
  assert.equal(reloaded.nemesesDefeated, 0);
});

test('formatPtNumber and summarizeTimeAttackRecords format cleanly', () => {
  assert.equal(formatPtNumber(18000), '18.000');
  assert.equal(formatPtNumber(0), '0');
  assert.equal(formatCareerTime(150), '02:30');

  const empty = createEmptyCareerStats();
  assert.deepEqual(summarizeTimeAttackRecords(empty), {
    recordedTracks: 0,
    bestTimeFormatted: '--:--',
  });

  const withTimes = applyCareerStatsDelta(empty, {
    stageCleared: { stageId: 2, timeSec: 162.2 },
  });
  assert.deepEqual(summarizeTimeAttackRecords(withTimes), {
    recordedTracks: 1,
    bestTimeFormatted: '02:42',
  });
});
