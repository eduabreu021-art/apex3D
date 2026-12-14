import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllTrackGhosts,
  computeGhostTimeDelta,
  createGhostRecorder,
  formatGhostDelta,
  formatTimeAttackClock,
  GHOST_SAMPLE_INTERVAL_SEC,
  loadAllTrackGhosts,
  loadTrackGhost,
  recordGhostSample,
  sampleGhostAtTime,
  saveTrackGhostIfFaster,
} from './timeAttack';
import {
  ALL_20_TRACK_IDS,
  CAR_DOSSIER_CATALOG,
  CAREER_RANK_ORDER,
  computeCareerRank,
  computeOverallCompletionPct,
  getCarMastery,
  getCarTechSheet,
  getFavoriteCar,
} from './carDossier';
import { ALL_CARS, BONUS_TRACK_ORDER, LEGENDARY_CAR_IDS, STAGE_ORDER } from './stages';
import { applyCareerStatsDelta, createEmptyCareerStats, StorageLike } from './stats';
import { createEmptyUnlockState } from './unlocks';
import { GhostSample, TIME_ATTACK_GHOSTS_STORAGE_KEY } from './types';

function createMemoryStorage(maxBytes = Infinity): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (value.length > maxBytes) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

test('10 Hz ghost recorder captures every 100ms and stays far under 5 MB for 20 tracks', () => {
  const recorder = createGhostRecorder();
  assert.equal(GHOST_SAMPLE_INTERVAL_SEC, 0.1);

  // Simulate 60 FPS for 10 seconds (600 frames)
  for (let frame = 0; frame <= 600; frame++) {
    const t = frame / 60;
    recordGhostSample(recorder, t, Math.sin(t) * 24, t * 95, Math.cos(t) * 0.4, frame % 120 < 40);
  }
  // Should be ~101 samples (t = 0.0, 0.1, ..., 10.0)
  assert.ok(recorder.samples.length >= 99 && recorder.samples.length <= 103);

  // Verify forced finish endpoint is always recorded
  const forced = recordGhostSample(recorder, 10.04, 12.5, 954.2, 0.15, true, true);
  assert.equal(forced, true);
  const last = recorder.samples[recorder.samples.length - 1];
  assert.equal(last[0], 10.04);
  assert.equal(last[4], 1);

  // Storage footprint check: 20 full 3-minute tracks (1800 samples each) must be well under 5 MB
  const bigMap: Record<string, unknown> = {};
  const sampleRun: GhostSample[] = [];
  for (let i = 0; i < 1800; i++) {
    sampleRun.push([Math.round(i * 10) / 100, -35.4, i * 11.2, 0.25, i % 3 === 0 ? 1 : 0]);
  }
  for (const trackId of ALL_20_TRACK_IDS) {
    bigMap[String(trackId)] = {
      trackId,
      carId: 'apex_gt96',
      bestTimeSec: 180,
      samples: sampleRun,
      recordedAt: 1700000000000,
    };
  }
  const bytes = Buffer.byteLength(JSON.stringify(bigMap), 'utf8');
  assert.ok(bytes < 2_500_000, `Expected < 2.5 MB for 20x 3-min ghosts, got ${bytes} bytes`);
});

test('60 FPS ghost interpolation smoothly lerps roadOffsetX, distanceMeters, and steerAngle', () => {
  const samples: GhostSample[] = [
    [0.0, 0, 0, 0, 0],
    [0.1, 20, 10, 0.4, 1],
    [0.2, 10, 25, -0.2, 0],
  ];

  const before = sampleGhostAtTime(samples, -1);
  assert.ok(before);
  assert.equal(before.roadOffsetX, 0);
  assert.equal(before.finished, false);

  const mid = sampleGhostAtTime(samples, 0.05);
  assert.ok(mid);
  assert.ok(Math.abs(mid.roadOffsetX - 10) < 0.001);
  assert.ok(Math.abs(mid.distanceMeters - 5) < 0.001);
  assert.ok(Math.abs(mid.steerAngle - 0.2) < 0.001);
  assert.equal(mid.finished, false);

  const mid2 = sampleGhostAtTime(samples, 0.15);
  assert.ok(mid2);
  assert.ok(Math.abs(mid2.roadOffsetX - 15) < 0.001);
  assert.ok(Math.abs(mid2.distanceMeters - 17.5) < 0.001);
  assert.ok(Math.abs(mid2.steerAngle - 0.1) < 0.001);

  const after = sampleGhostAtTime(samples, 0.5);
  assert.ok(after);
  assert.equal(after.distanceMeters, 25);
  assert.equal(after.finished, true);
});

test('computeGhostTimeDelta returns negative when ahead and positive when behind', () => {
  const samples: GhostSample[] = [
    [0, 0, 0, 0, 0],
    [10, 0, 1000, 0, 0],
    [20, 0, 2000, 0, 1],
  ];

  // Player reaches 1000m at 9.58s vs ghost 10.00s -> -0.42s (ahead)
  assert.equal(computeGhostTimeDelta(samples, 9.58, 1000), -0.42);
  assert.equal(formatGhostDelta(-0.42), '-0.42s');

  // Player reaches 1000m at 10.35s vs ghost 10.00s -> +0.35s (behind)
  assert.equal(computeGhostTimeDelta(samples, 10.35, 1000), 0.35);
  assert.equal(formatGhostDelta(0.35), '+0.35s');

  // Midpoint interpolation: 1500m -> ghost was at 15.0s; player at 14.2s -> -0.8s
  assert.equal(computeGhostTimeDelta(samples, 14.2, 1500), -0.8);
  assert.equal(formatTimeAttackClock(75.42), '01:15.42');
  assert.equal(formatTimeAttackClock(null), '--:--.--');
});

test('saveTrackGhostIfFaster saves only faster runs and prunes safely on QuotaExceededError', () => {
  const storage = createMemoryStorage();
  const slowSamples: GhostSample[] = [
    [0, 0, 0, 0, 0],
    [100, 5, 5000, 0, 0],
  ];
  const fastSamples: GhostSample[] = [
    [0, 0, 0, 0, 0],
    [92.5, -4, 5000, 0.1, 1],
  ];

  const first = saveTrackGhostIfFaster(1, 'apex_gt96', 100, slowSamples, storage);
  assert.equal(first.saved, true);
  assert.equal(first.isNewRecord, true);
  assert.equal(first.beatPreviousGhost, false);

  const slower = saveTrackGhostIfFaster(1, 'apex_gt96', 105.2, slowSamples, storage);
  assert.equal(slower.saved, false);
  assert.equal(slower.isNewRecord, false);
  assert.equal(slower.beatPreviousGhost, false);

  const faster = saveTrackGhostIfFaster(1, 'phantom_lmp', 92.5, fastSamples, storage);
  assert.equal(faster.saved, true);
  assert.equal(faster.isNewRecord, true);
  assert.equal(faster.beatPreviousGhost, true);
  assert.equal(faster.previousBestSec, 100);

  const loaded = loadTrackGhost(1, storage);
  assert.ok(loaded);
  assert.equal(loaded.bestTimeSec, 92.5);
  assert.equal(loaded.carId, 'phantom_lmp');

  // QuotaExceededError fallback: tight cap forces oldest-ghost pruning without throwing
  const tightStorage = createMemoryStorage(420);
  saveTrackGhostIfFaster(1, 'apex_gt96', 80, fastSamples, tightStorage);
  const secondTrack = saveTrackGhostIfFaster('b1', 'chrono_85', 75, fastSamples, tightStorage);
  assert.equal(secondTrack.saved, true);
  const remaining = loadAllTrackGhosts(tightStorage);
  assert.ok(remaining['b1']);

  clearAllTrackGhosts(storage);
  assert.equal(storage.getItem(TIME_ATTACK_GHOSTS_STORAGE_KEY), null);
});

test('CAR_DOSSIER_CATALOG covers all 31 cars with valid specs and zero real-world brands', () => {
  assert.equal(ALL_CARS.length, 31);
  assert.equal(ALL_20_TRACK_IDS.length, 30);

  const forbiddenBrands =
    /\b(ferrari|porsche|lamborghini|nissan|toyota|dodge|ford|chevrolet|bmw|mercedes|audi|honda|mazda|subaru|mitsubishi|mclaren|delorean|bugatti|volkswagen|pontiac|cadillac|pagani|koenigsegg|aston martin|jaguar|maserati|lotus|alfa romeo)\b/i;

  for (const car of ALL_CARS) {
    const sheet = getCarTechSheet(car.id);
    assert.equal(sheet.id, car.id);
    assert.ok(
      ['Street Tuner', 'Muscle V8', 'Grupo B Rally', 'Interceptor', 'Protótipo'].includes(
        sheet.category
      ),
      `Invalid category for ${car.id}`
    );
    assert.ok(['RWD', 'AWD', 'FWD'].includes(sheet.drivetrainCode));
    assert.ok(sheet.powerCv >= 250 && sheet.powerCv <= 1500);
    assert.ok(sheet.weightKg >= 750 && sheet.weightKg <= 4000);
    assert.ok(sheet.bio90s.length > 35);
    assert.ok(sheet.specialty.length > 10);

    const combinedText = `${car.name} ${car.tagline} ${sheet.engine} ${sheet.bio90s} ${sheet.specialty}`;
    assert.equal(
      forbiddenBrands.test(combinedText),
      false,
      `Found real-world brand in ${car.id}: ${combinedText}`
    );
  }
  assert.equal(Object.keys(CAR_DOSSIER_CATALOG).length, 31);
});

test('Career Rank, completion percentage, per-car mastery and favorite car compute accurately', () => {
  const emptyStats = createEmptyCareerStats();
  const emptyUnlocks = createEmptyUnlockState();

  assert.equal(computeCareerRank(emptyStats, emptyUnlocks).rank, 'NOVATO');
  assert.equal(computeOverallCompletionPct(emptyStats, emptyUnlocks), 0);
  assert.equal(getFavoriteCar(emptyStats), null);

  // Accumulate mastery and career telemetry
  let stats = applyCareerStatsDelta(emptyStats, {
    carId: 'vulcan_v6',
    distanceKmDelta: 42.5,
    winsDelta: 2,
    takedownsAndPileupsDelta: 18,
    nearMissesDelta: 30,
    police5StarEscapesDelta: 1,
    perfectStuntFlipsDelta: 4,
    trackScoreCleared: { trackId: 1, score: 44500 },
    timeAttackCleared: { trackId: 'b1', timeSec: 112.37 },
  });

  const mastery = getCarMastery(stats, 'vulcan_v6');
  assert.equal(mastery.distanceKm, 42.5);
  assert.equal(mastery.wins, 2);
  assert.equal(mastery.takedowns, 18);
  assert.equal(stats.police5StarEscapes, 1);
  assert.equal(stats.perfectStuntFlips, 4);
  assert.equal(stats.trackHighScores['1'], 44500);
  assert.equal(stats.timeAttackBestTimes['b1'], 112.37);

  const fav = getFavoriteCar(stats);
  assert.ok(fav);
  assert.equal(fav.carId, 'vulcan_v6');

  // Full 100% completion reaches MESTRE APEX and 100%
  const maxedUnlocks = {
    ...createEmptyUnlockState(),
    unlockedCars: [...LEGENDARY_CAR_IDS],
    clearedStages: [...STAGE_ORDER],
    clearedBonusTracks: [...BONUS_TRACK_ORDER],
    unlockedBonusTracks: [...BONUS_TRACK_ORDER],
    escapedPolice3Stars: true,
    survivedPolice5Stars60s: true,
    timeAttackGhostsBeaten: 5,
  };
  for (const tid of ALL_20_TRACK_IDS) {
    stats = applyCareerStatsDelta(stats, { timeAttackCleared: { trackId: tid, timeSec: 95.12 } });
  }
  const topRank = computeCareerRank(stats, maxedUnlocks);
  assert.equal(topRank.rank, CAREER_RANK_ORDER[CAREER_RANK_ORDER.length - 1]);
  assert.equal(topRank.rank, 'MESTRE APEX');
  assert.equal(computeOverallCompletionPct(stats, maxedUnlocks), 100);
});
