import assert from 'node:assert/strict';
import test from 'node:test';
import { getHorizonSkyPalette } from './artDirection';
import { CAMPAIGN_SECTOR_TARGET_QUOTAS } from './constants';
import { runSaveMigrationV3 } from './saveMigration';
import { StorageLike } from './stats';
import {
  BONUS_TRACK_ORDER,
  BONUS_TRACKS,
  CAMPAIGN_ACTS,
  DEFINITIVE_TRACKS,
  getActForStage,
  getCampaignActMeta,
  getCampaignOrder,
  getNextStageId,
  getRioTracks,
  getStageIdAtCampaignOrder,
  getStagesByAct,
  getTrackBySlug,
  getTrackConfig,
  getTrackSlug,
  isFinalCampaignStage,
  LEGACY_TO_NEW_TRACK_MAP,
  RIVAL_BOSSES,
  STAGE_ORDER,
  STAGES,
  TOTAL_CAMPAIGN_TRACKS,
  TOTAL_SPECIAL_TRACKS,
  TOTAL_TRACK_COUNT,
  TRACK_RAMP_CONFIG,
} from './tracks';
import {
  CampaignActId,
  CAREER_STATS_STORAGE_KEY,
  HIGH_SCORE_STORAGE_KEY,
  LEGACY_TRACK_RECORDS_STORAGE_KEY,
  SAVE_BACKUP_PRE_V3_STORAGE_KEY,
  SAVE_VERSION_STORAGE_KEY,
  StageId,
  TIME_ATTACK_GHOSTS_STORAGE_KEY,
} from './types';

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

test('Definitive catalog has exactly 30 tracks (25 Campaign in 5 Acts + 5 Specials) with stable text slugs', () => {
  assert.equal(CAMPAIGN_ACTS.length, 5);
  assert.equal(TOTAL_CAMPAIGN_TRACKS, 25);
  assert.equal(TOTAL_SPECIAL_TRACKS, 5);
  assert.equal(TOTAL_TRACK_COUNT, 30);
  assert.equal(DEFINITIVE_TRACKS.length, 30);
  assert.equal(STAGE_ORDER.length, 25);
  assert.equal(Object.keys(STAGES).length, 25);
  assert.equal(Object.keys(RIVAL_BOSSES).length, 25);
  assert.equal(BONUS_TRACK_ORDER.length, 5);
  assert.equal(Object.keys(BONUS_TRACKS).length, 5);

  const seenSlugs = new Set<string>();
  const seenStageIds = new Set<StageId>();

  for (let i = 0; i < DEFINITIVE_TRACKS.length; i++) {
    const meta = DEFINITIVE_TRACKS[i];
    assert.equal(meta.trackNumber, i + 1);
    assert.equal(typeof meta.id, 'string');
    assert.ok(/^[a-z0-9-]+$/.test(meta.id), `Track slug must be kebab-case string: ${meta.id}`);
    assert.equal(seenSlugs.has(meta.id), false, `Duplicate track slug: ${meta.id}`);
    seenSlugs.add(meta.id);
    assert.equal(getTrackBySlug(meta.id)?.engineId, meta.engineId);
    assert.equal(getTrackSlug(meta.engineId), meta.id);
    assert.ok(['none', 'short', 'long'].includes(meta.hasTunnel));
    assert.equal(typeof meta.hasParallax, 'boolean');
    assert.ok(meta.maxStars >= 2 && meta.maxStars <= 5);
    assert.ok(Array.isArray(meta.legacyIds));
  }

  let expectedOrder = 1;
  for (const act of CAMPAIGN_ACTS) {
    assert.equal(act.stageIds.length, 5, `Act ${act.id} must have exactly 5 tracks`);
    const actStages = getStagesByAct(act.id);
    assert.equal(actStages.length, 5);
    assert.equal(getCampaignActMeta(act.id).title, act.title);

    for (const sid of act.stageIds) {
      assert.equal(seenStageIds.has(sid), false, `Duplicate stage ID ${sid}`);
      seenStageIds.add(sid);
      const cfg = STAGES[sid];
      assert.equal(cfg.type, 'campaign');
      assert.equal(cfg.act, act.id);
      assert.equal(cfg.actTitle, act.title);
      assert.equal(cfg.actWantedRange, act.wantedRange);
      assert.equal(cfg.campaignOrder, expectedOrder);
      assert.equal(getActForStage(sid).id, act.id);
      assert.equal(getCampaignOrder(sid), expectedOrder);
      assert.equal(getStageIdAtCampaignOrder(expectedOrder), sid);
      expectedOrder += 1;
    }
  }
  assert.equal(seenStageIds.size, 25);

  assert.equal(getNextStageId(5), 6);
  assert.equal(getNextStageId(10), 11);
  assert.equal(getNextStageId(15), 16);
  assert.equal(getNextStageId(20), 21);
  assert.equal(isFinalCampaignStage(25), true);
  assert.equal(getNextStageId(25), null);
});

test('TRACK_RAMP_CONFIG sets Act score metas, +8% traffic scaling, and CR multipliers accurately', () => {
  assert.deepEqual(TRACK_RAMP_CONFIG.targetScoreByAct, {
    1: 18000,
    2: 22000,
    3: 27000,
    4: 33000,
    5: 40000,
  });
  assert.deepEqual(TRACK_RAMP_CONFIG.trafficMultiplierByAct, {
    1: 1.0,
    2: 1.08,
    3: 1.16,
    4: 1.24,
    5: 1.32,
  });
  assert.deepEqual(TRACK_RAMP_CONFIG.crMultiplierByAct, {
    1: 1.0,
    2: 1.4,
    3: 1.9,
    4: 2.5,
    5: 3.2,
  });
  assert.equal(TRACK_RAMP_CONFIG.specialCrMultiplier, 3.0);

  for (const sid of STAGE_ORDER) {
    const cfg = STAGES[sid];
    const act = cfg.act as CampaignActId;
    assert.equal(cfg.targetScore, TRACK_RAMP_CONFIG.targetScoreByAct[act]);
    assert.equal(CAMPAIGN_SECTOR_TARGET_QUOTAS[sid], TRACK_RAMP_CONFIG.targetScoreByAct[act]);
    assert.equal(cfg.trafficMultiplier, TRACK_RAMP_CONFIG.trafficMultiplierByAct[act]);
    assert.equal(cfg.crMultiplier, TRACK_RAMP_CONFIG.crMultiplierByAct[act]);
  }
});

test('All Rio circuits (05, 10, 15, 20 + Special 30) are flagged as non-tunnel Rio tracks', () => {
  const rioTracks = getRioTracks();
  assert.deepEqual(
    rioTracks.map((t) => t.id),
    [5, 10, 15, 20]
  );
  assert.deepEqual(
    rioTracks.map((t) => t.act),
    [1, 2, 3, 4]
  );

  assert.match(STAGES[5].name, /Zona Sul/i);
  assert.match(STAGES[10].name, /Barra da Tijuca/i);
  assert.match(STAGES[15].name, /Centro RJ/i);
  assert.match(STAGES[20].name, /Santa Teresa/i);
  assert.match(BONUS_TRACKS.b5.name, /Copa Tricolor/i);
  assert.equal(BONUS_TRACKS.b5.isRioTrack, true);

  for (const track of [...rioTracks, BONUS_TRACKS.b5]) {
    assert.equal(track.isRioTrack, true);
    assert.equal(track.isTunnel, false, `Rio track ${track.id} must not be full tunnel`);
  }
});

test('runSaveMigrationV3 backs up pre-v3 save, remaps legacy IDs, archives unmapped tracks, preserves global stats, and runs strictly once', () => {
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['1'].engineId, 1);
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['2'].engineId, 5);
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['5'].engineId, 2);
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['6'].engineId, 7);
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['8'].engineId, 8);
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['b3'].engineId, 'b1');
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['b1'].engineId, 'b2');
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['b2'].engineId, 'b3');

  const store = createMemoryStorage();
  store.setItem(HIGH_SCORE_STORAGE_KEY, '98765');
  store.setItem(
    CAREER_STATS_STORAGE_KEY,
    JSON.stringify({
      totalDistanceKm: 420.5,
      maxSpeedKmh: 452,
      trackHighScores: {
        '2': 24000,
        '3': 21000,
      },
      timeAttackBestTimes: {
        '2': 52.4,
        '3': 55.1,
        b1: 48.9,
        b3: 44.2,
      },
      carMastery: {
        apex_gt96: { distanceKm: 120, wins: 4 },
      },
    })
  );
  store.setItem(
    TIME_ATTACK_GHOSTS_STORAGE_KEY,
    JSON.stringify({
      '2': { trackId: 2, carId: 'apex_gt96', bestTimeSec: 52.4, recordedAt: 1000, samples: [] },
      '4': { trackId: 4, carId: 'apex_gt96', bestTimeSec: 59.0, recordedAt: 1000, samples: [] },
      b2: { trackId: 'b2', carId: 'chrono_85', bestTimeSec: 49.5, recordedAt: 1000, samples: [] },
    })
  );

  const firstRun = runSaveMigrationV3(store);
  assert.equal(firstRun.migrated, true);
  assert.equal(firstRun.backedUp, true);
  assert.equal(firstRun.toVersion, 3);
  assert.equal(store.getItem(SAVE_VERSION_STORAGE_KEY), '3');

  const backupRaw = store.getItem(SAVE_BACKUP_PRE_V3_STORAGE_KEY);
  assert.ok(backupRaw);
  const backup = JSON.parse(backupRaw);
  assert.equal(backup.keys[HIGH_SCORE_STORAGE_KEY], '98765');

  const archive = JSON.parse(store.getItem(LEGACY_TRACK_RECORDS_STORAGE_KEY) || '{}');
  assert.equal(archive.trackHighScores['3'], 21000);
  assert.equal(archive.timeAttackBestTimes['3'], 55.1);

  assert.equal(store.getItem(HIGH_SCORE_STORAGE_KEY), '98765');
  const migratedStats = JSON.parse(store.getItem(CAREER_STATS_STORAGE_KEY) || '{}');
  assert.equal(migratedStats.totalDistanceKm, 420.5);
  assert.equal(migratedStats.carMastery.apex_gt96.wins, 4);
  assert.equal(migratedStats.trackHighScores['5'], 24000);
  assert.equal(migratedStats.timeAttackBestTimes['5'], 52.4);
  assert.equal(migratedStats.timeAttackBestTimes['b2'], 48.9);
  assert.equal(migratedStats.timeAttackBestTimes['b1'], 44.2);

  const migratedGhosts = JSON.parse(store.getItem(TIME_ATTACK_GHOSTS_STORAGE_KEY) || '{}');
  assert.equal(migratedGhosts['5'].trackId, 5);
  assert.equal(migratedGhosts['b3'].trackId, 'b3');
  assert.equal(migratedGhosts['4'], undefined);

  const secondRun = runSaveMigrationV3(store);
  assert.equal(secondRun.migrated, false);
  assert.equal(secondRun.fromVersion, 3);
  assert.equal(secondRun.backedUp, false);
});

test('Every single track (25 Campaign + 5 Specials) resolves config and horizon sky palette', () => {
  for (const tid of [...STAGE_ORDER, ...BONUS_TRACK_ORDER]) {
    const cfg = getTrackConfig(tid);
    assert.equal(cfg.id, tid);
    assert.ok(cfg.distanceMeters >= 9000);
    const sky = getHorizonSkyPalette(tid);
    assert.ok(sky.top && sky.mid && sky.bottom);
  }
});
