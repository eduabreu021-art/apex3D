import assert from 'node:assert/strict';
import test from 'node:test';
import { getHorizonSkyPalette } from './artDirection';
import { ALLOWED_CADU_THEMES } from './cadu';
import { CAMPAIGN_SECTOR_TARGET_QUOTAS } from './constants';
import { getRegionalTrafficPool } from './ecosystem';
import {
  isStageUnlockedForMode,
  loadUnlockedCampaignStage,
  saveUnlockedCampaignStage,
} from './menuState';
import { getPoliceCap, loadUnlockedTakedownStage, saveUnlockedTakedownStage } from './physics';
import { runSaveMigrationV3 } from './saveMigration';
import { CAR_SPECS } from './stages';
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
  getSpecialPrizeCarId,
  getStageIdAtCampaignOrder,
  getStagesByAct,
  getTrackBySlug,
  getTrackConfig,
  getTrackSlug,
  isFinalCampaignStage,
  LEGACY_TO_NEW_TRACK_MAP,
  RIVAL_BOSSES,
  SPECIAL_NEMESIS_PRIZES,
  STAGE_ORDER,
  STAGES,
  TOTAL_CAMPAIGN_TRACKS,
  TOTAL_SPECIAL_TRACKS,
  TOTAL_TRACK_COUNT,
  TRACK_RAMP_CONFIG,
} from './tracks';
import {
  CAMPAIGN_UNLOCK_STORAGE_KEY,
  CampaignActId,
  CAREER_STATS_STORAGE_KEY,
  HIGH_SCORE_STORAGE_KEY,
  LEGACY_TRACK_RECORDS_STORAGE_KEY,
  SAVE_BACKUP_PRE_V3_STORAGE_KEY,
  SAVE_VERSION_STORAGE_KEY,
  STAGE_RECORDS_STORAGE_KEY,
  StageId,
  TAKEDOWN_UNLOCK_STORAGE_KEY,
  TIME_ATTACK_GHOSTS_STORAGE_KEY,
  UNLOCKS_STORAGE_KEY,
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

  // Exact sequential Act transitions: completing 5, 10, 15, 20 opens next Act; 25 is Finale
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

test('All Rio circuits (05, 10, 15, 20 + Special 30) are Cadu-compatible and use Rio regional traffic', () => {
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
    assert.equal(track.isTunnel, false, `Rio track ${track.id} must not be full tunnel for Cadu`);
    assert.equal(
      ALLOWED_CADU_THEMES.has(track.theme),
      true,
      `Rio track ${track.id} theme "${track.theme}" must be Cadu-compatible`
    );
    const pool = getRegionalTrafficPool(track.id);
    assert.equal(
      pool.light.includes('taxi_rio'),
      true,
      `Rio track ${track.id} should include taxi_rio in light traffic pool`
    );
  }
});

test('getPoliceCap enforces exact Wanted ★ progression for Campaign (1..25) and ★2 cap for all 5 Specials', () => {
  const expectedStars: Record<number, number> = {
    1: 2, 2: 2, 3: 2, 4: 2, 5: 2,
    6: 3, 7: 3, 8: 3, 9: 3, 10: 3,
    11: 3, 12: 3, 13: 3, 14: 4, 15: 4,
    16: 4, 17: 4, 18: 4, 19: 4, 20: 4,
    21: 5, 22: 5, 23: 5, 24: 5, 25: 5,
  };

  for (const sid of STAGE_ORDER) {
    const cfg = STAGES[sid];
    assert.equal(cfg.maxStars, expectedStars[sid], `Stage ${sid} maxStars mismatch`);
    const cap = getPoliceCap('arcade', sid);
    assert.equal(cap.maxStars, expectedStars[sid], `getPoliceCap('arcade', ${sid}) mismatch`);
  }

  // Specials (26..30 / 'b1'..'b5'): ★2, no helicopter, no EMP, no spikes, no heavy blocks
  for (const bid of BONUS_TRACK_ORDER) {
    assert.equal(BONUS_TRACKS[bid].maxStars, 2);
    const cap = getPoliceCap('arcade', bid);
    assert.equal(cap.maxStars, 2);
    assert.equal(cap.allowHeli, false);
    assert.equal(cap.allowEMP, false);
    assert.equal(cap.allowSpikes, false);
    assert.equal(cap.allowHeavyBlocks, false);
  }
  for (let n = 26; n <= 30; n++) {
    const cap = getPoliceCap('arcade', n);
    assert.equal(cap.maxStars, 2);
    assert.equal(cap.allowHeli, false);
    assert.equal(cap.allowEMP, false);
  }

  // Every Special (b1..b5) has a distinct Nemesis boss whose prize car exists in CAR_SPECS
  const prizeIds = new Set<string>();
  for (const bid of BONUS_TRACK_ORDER) {
    const bt = BONUS_TRACKS[bid];
    const prize = getSpecialPrizeCarId(bid);
    assert.equal(prize, SPECIAL_NEMESIS_PRIZES[bid]);
    assert.equal(prize, bt.boss.carId);
    assert.ok(CAR_SPECS[prize], `Missing CAR_SPECS entry for ${prize}`);
    assert.equal(prizeIds.has(prize), false, `Duplicate special prize car ${prize}`);
    prizeIds.add(prize);
  }
  assert.equal(SPECIAL_NEMESIS_PRIZES.b5, 'apex_tricolor');
});

test('runSaveMigrationV3 backs up pre-v3 save, remaps legacy IDs, archives unmapped tracks, preserves global stats, and runs strictly once', () => {
  // Confirm explicit required mappings in LEGACY_TO_NEW_TRACK_MAP
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['1'].engineId, 1);
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['2'].engineId, 5); // Copacabana -> 05 Zona Sul
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['5'].engineId, 2); // Monument Valley -> 02 Rota 66
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['6'].engineId, 7); // Monte Carlo -> 07 Riviera de Mônaco
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['8'].engineId, 8); // Autobahn -> 08 Autobahn Noturna
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['b3'].engineId, 'b1'); // Overdrive 2099 -> 26 Autobahn Fantasma
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['b1'].engineId, 'b2'); // Tempestade '85 -> 27 Touge dos Deuses
  assert.equal(LEGACY_TO_NEW_TRACK_MAP['b2'].engineId, 'b3'); // Canyon do Diabo -> 28 Fuga do Cânion 666

  const store = createMemoryStorage();
  store.setItem(HIGH_SCORE_STORAGE_KEY, '98765');
  store.setItem(CAMPAIGN_UNLOCK_STORAGE_KEY, '8');
  store.setItem(TAKEDOWN_UNLOCK_STORAGE_KEY, '6');
  store.setItem(
    STAGE_RECORDS_STORAGE_KEY,
    JSON.stringify({
      '1': 19500, // -> 1
      '2': 24000, // Copacabana -> 5
      '3': 21000, // unmapped -> archived
      '5': 23000, // Monument Valley -> 2
      '6': 26500, // Monte Carlo -> 7
      '8': 31000, // Autobahn -> 8
      '14': 29999, // unmapped -> archived
    })
  );
  store.setItem(
    CAREER_STATS_STORAGE_KEY,
    JSON.stringify({
      totalKm: 420.5,
      racesCompleted: 18,
      takedownsAndPileups: 44,
      maxSpeedKmh: 452,
      rivalsDefeated: 5,
      nemesesDefeated: 2,
      timeAttackBestTimes: {
        '2': 52.4, // -> 5
        '3': 55.1, // unmapped -> archived
        b1: 48.9, // -> b2
        b3: 44.2, // -> b1
      },
      carMastery: {
        apex_gt96: { kmDriven: 120, racesCompleted: 6, wins: 4, bestSpeedKmh: 440, takedowns: 12 },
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
  store.setItem(
    UNLOCKS_STORAGE_KEY,
    JSON.stringify({
      unlockedCars: ['blackbird_v8', 'countach_lp88'],
      unlockedBonusTracks: ['b1', 'b3'],
      clearedStages: [1, 2, 5, 6, 8, 3],
      clearedBonusTracks: ['b3'],
      escapedPolice3Stars: true,
      survivedPolice5Stars60s: false,
      timeAttackGhostsBeaten: 3,
    })
  );

  // Run migration first time
  const firstRun = runSaveMigrationV3(store);
  assert.equal(firstRun.migrated, true);
  assert.equal(firstRun.backedUp, true);
  assert.equal(firstRun.toVersion, 3);
  assert.equal(store.getItem(SAVE_VERSION_STORAGE_KEY), '3');

  // Verify raw backup exists and preserves original unmutated snapshot
  const backupRaw = store.getItem(SAVE_BACKUP_PRE_V3_STORAGE_KEY);
  assert.ok(backupRaw);
  const backup = JSON.parse(backupRaw);
  assert.equal(backup.keys[HIGH_SCORE_STORAGE_KEY], '98765');
  assert.ok(backup.keys[STAGE_RECORDS_STORAGE_KEY].includes('"2":24000'));

  // Verify remapped stage records
  const migratedRecords = JSON.parse(store.getItem(STAGE_RECORDS_STORAGE_KEY) || '{}');
  assert.equal(migratedRecords['1'], 19500);
  assert.equal(migratedRecords['2'], 23000); // came from old 5
  assert.equal(migratedRecords['5'], 24000); // came from old 2
  assert.equal(migratedRecords['7'], 26500); // came from old 6
  assert.equal(migratedRecords['8'], 31000); // came from old 8
  assert.equal(migratedRecords['3'], 0); // unmapped NOT forced onto new 3 (archived instead)

  // Verify unmapped tracks archived intact without deletion
  const archive = JSON.parse(store.getItem(LEGACY_TRACK_RECORDS_STORAGE_KEY) || '{}');
  assert.equal(archive.stageRecords['3'], 21000);
  assert.equal(archive.stageRecords['14'], 29999);
  assert.equal(archive.timeAttackBestTimes['3'], 55.1);
  assert.ok(archive.clearedLegacyStages.includes('3'));
  assert.ok(backup.keys[TIME_ATTACK_GHOSTS_STORAGE_KEY].includes('"4"'));

  // Verify global stats & cars preserved intact, Time Attack bests remapped
  assert.equal(store.getItem(HIGH_SCORE_STORAGE_KEY), '98765');
  const migratedStats = JSON.parse(store.getItem(CAREER_STATS_STORAGE_KEY) || '{}');
  assert.equal(migratedStats.totalKm, 420.5);
  assert.equal(migratedStats.takedownsAndPileups, 44);
  assert.equal(migratedStats.carMastery.apex_gt96.wins, 4);
  assert.equal(migratedStats.timeAttackBestTimes['5'], 52.4);
  assert.equal(migratedStats.timeAttackBestTimes['b2'], 48.9);
  assert.equal(migratedStats.timeAttackBestTimes['b1'], 44.2);

  // Verify ghosts remapped cleanly
  const migratedGhosts = JSON.parse(store.getItem(TIME_ATTACK_GHOSTS_STORAGE_KEY) || '{}');
  assert.equal(migratedGhosts['5'].trackId, 5);
  assert.equal(migratedGhosts['b3'].trackId, 'b3');
  assert.equal(migratedGhosts['4'], undefined);

  // Verify cars preserved + bonus tracks & cleared stages remapped
  const migratedUnlocks = JSON.parse(store.getItem(UNLOCKS_STORAGE_KEY) || '{}');
  assert.deepEqual(migratedUnlocks.unlockedCars, ['blackbird_v8', 'countach_lp88']);
  assert.ok(migratedUnlocks.unlockedBonusTracks.includes('b1'));
  assert.ok(migratedUnlocks.unlockedBonusTracks.includes('b2'));
  assert.ok(migratedUnlocks.clearedBonusTracks.includes('b1'));
  assert.ok(migratedUnlocks.clearedStages.includes(5));
  assert.ok(migratedUnlocks.clearedStages.includes(7));
  assert.ok(migratedUnlocks.clearedStages.includes(8));

  // Unlock rank upgraded sequentially up to max cleared/unlocked (cleared 8 => at least 9 unlocked)
  assert.ok(Number(store.getItem(CAMPAIGN_UNLOCK_STORAGE_KEY)) >= 9);
  assert.ok(Number(store.getItem(TAKEDOWN_UNLOCK_STORAGE_KEY)) >= 7);

  // Idempotency: second run is a strict no-op
  const secondRun = runSaveMigrationV3(store);
  assert.equal(secondRun.migrated, false);
  assert.equal(secondRun.fromVersion, 3);
  assert.equal(secondRun.backedUp, false);
});

test('Unlock storage helpers enforce monotonic 1..25 progression', () => {
  const store = createMemoryStorage();
  const g = globalThis as { window?: { localStorage: StorageLike } };
  const prevWindow = g.window;
  g.window = { localStorage: store };
  try {
    store.setItem(SAVE_VERSION_STORAGE_KEY, '3');
    store.setItem(CAMPAIGN_UNLOCK_STORAGE_KEY, '8');
    saveUnlockedCampaignStage(12);
    saveUnlockedCampaignStage(6); // lower value must NOT regress
    saveUnlockedTakedownStage(10);
    assert.equal(loadUnlockedCampaignStage(), 12);
    assert.equal(loadUnlockedTakedownStage(), 10);

    // Sequential Act gating check
    assert.equal(isStageUnlockedForMode(10, 'arcade', 10, 1), true);
    assert.equal(isStageUnlockedForMode(11, 'arcade', 10, 1), false);
    assert.equal(isStageUnlockedForMode(11, 'arcade', 11, 1), true);
  } finally {
    if (prevWindow === undefined) {
      delete g.window;
    } else {
      g.window = prevWindow;
    }
  }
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
