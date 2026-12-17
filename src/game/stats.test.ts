import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCareerStatsDelta,
  computeCareerRank,
  createEmptyCareerStats,
  formatCareerTime,
  formatPtNumber,
  loadCareerStats,
  resetCareerStats,
  sanitizeCareerStats,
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
  assert.equal(computeCareerRank(stats).rank, 'NOVATO');

  stats = applyCareerStatsDelta(stats, {
    score: 24500,
    speedKmh: 432,
    distanceKmDelta: 12.4,
    perfectStuntFlipsDelta: 2,
    carId: 'torino_turbo',
    winsDelta: 1,
    stageCleared: { stageId: 1, timeSec: 158.4 },
  });
  saveCareerStats(stats, store);

  const raw = store.getItem(CAREER_STATS_STORAGE_KEY);
  assert.ok(raw, 'apex96_stats key must be written in storage');

  const reloaded = loadCareerStats(store);
  assert.equal(reloaded.highScore, 24500);
  assert.equal(reloaded.maxSpeedKmh, 432);
  assert.equal(reloaded.totalDistanceKm, 12.4);
  assert.equal(reloaded.perfectStuntFlips, 2);
  assert.equal(reloaded.timeAttackBestTimes[1], 158.4);
  assert.equal(reloaded.carMastery.torino_turbo?.distanceKm, 12.4);
  assert.equal(reloaded.carMastery.torino_turbo?.wins, 1);
  assert.notEqual(computeCareerRank(reloaded).rank, 'NOVATO');
});

test('sanitizeCareerStats ignores legacy combat/campaign JSON fields cleanly', () => {
  const sanitized = sanitizeCareerStats({
    highScore: 15000,
    maxSpeedKmh: 340,
    totalDistanceKm: 18.25,
    rivalsDefeated: 9,
    nemesesDefeated: 4,
    takedownsAndPileups: 70,
    campaignRank: 12,
  } as unknown as Partial<ReturnType<typeof createEmptyCareerStats>>);

  assert.equal(sanitized.highScore, 15000);
  assert.equal(sanitized.maxSpeedKmh, 340);
  assert.equal(sanitized.totalDistanceKm, 18.25);
  assert.equal('rivalsDefeated' in sanitized, false);
  assert.equal('campaignRank' in sanitized, false);
});

test('resetCareerStats writes zeroed stats under apex96_stats', () => {
  const store = createMemoryStorage();
  const filled = applyCareerStatsDelta(createEmptyCareerStats(), {
    score: 50000,
    speedKmh: 455,
    distanceKmDelta: 30,
  });
  saveCareerStats(filled, store);
  const cleared = resetCareerStats(store);
  assert.equal(cleared.highScore, 0);
  assert.equal(cleared.maxSpeedKmh, 0);
  assert.equal(cleared.totalDistanceKm, 0);

  const reloaded = loadCareerStats(store);
  assert.equal(reloaded.highScore, 0);
  assert.equal(reloaded.maxSpeedKmh, 0);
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
