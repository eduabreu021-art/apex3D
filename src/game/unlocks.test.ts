import assert from 'node:assert/strict';
import test from 'node:test';
import { getHorizonSkyPalette } from './artDirection';
import { getCarIgnitionProfile } from './audioTheory';
import {
  ALL_CARS,
  BONUS_TRACKS,
  BONUS_TRACK_ORDER,
  CAR_ROSTER,
  CAR_SPECS,
  LEGENDARY_CAR_IDS,
  LEGENDARY_CAR_ROSTER,
  RIVAL_BOSSES,
  STAGE_ORDER,
  STAGES,
  getTrackConfig,
} from './stages';
import { createEmptyCareerStats, StorageLike } from './stats';
import { StageId, UNLOCKS_STORAGE_KEY } from './types';
import {
  createEmptyUnlockState,
  evaluateUnlocks,
  isBonusTrackUnlocked,
  isCarUnlocked,
  loadUnlockState,
  resetUnlockState,
  saveUnlockState,
} from './unlocks';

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

const FORBIDDEN_REAL_BRANDS = [
  /\bmitsubishi\b/i,
  /\bdodge\b/i,
  /\btoyota\b/i,
  /\bmazda\b/i,
  /\bnissan\b/i,
  /\bhonda\b/i,
  /\bferrari\b/i,
  /\blamborghini\b/i,
  /\bdelorean\b/i,
  /\bporsche\b/i,
  /\bford\b/i,
  /\bchevy\b/i,
  /\bchevrolet\b/i,
  /\bbmw\b/i,
  /\bmercedes\b/i,
  /\baudi\b/i,
  /\bsubaru\b/i,
  /\bpontiac\b/i,
  /\bcadillac\b/i,
  /\bmad max\b/i,
  /\bbatmobile\b/i,
  /\bkitt\b/i,
  /\beclipse\b/i,
  /\bsupra\b/i,
  /\bskyline\b/i,
  /\brx-?7\b/i,
  /\bs2000\b/i,
  /\bcharger\b/i,
];

test('Content expansion defines exactly 31 original fictional cars (6 Base + 25 Legendary) and 30 tracks (25 Campaign + 5 Specials)', () => {
  assert.equal(CAR_ROSTER.length, 6);
  assert.equal(LEGENDARY_CAR_ROSTER.length, 25);
  assert.equal(LEGENDARY_CAR_IDS.length, 25);
  assert.equal(ALL_CARS.length, 31);
  assert.equal(Object.keys(CAR_SPECS).length, 31);

  assert.equal(STAGE_ORDER.length, 25);
  assert.equal(Object.keys(STAGES).length, 25);
  assert.equal(Object.keys(RIVAL_BOSSES).length, 25);
  assert.equal(BONUS_TRACK_ORDER.length, 5);
  assert.equal(Object.keys(BONUS_TRACKS).length, 5);

  // Every car has distinct ID, valid 1..10 stats, and a valid Web Audio ignition profile
  const ids = new Set<string>();
  for (const car of ALL_CARS) {
    assert.ok(!ids.has(car.id), `Duplicate car ID: ${car.id}`);
    ids.add(car.id);
    assert.ok(car.stats.speed >= 1 && car.stats.speed <= 10);
    assert.ok(car.stats.accel >= 1 && car.stats.accel <= 10);
    assert.ok(car.stats.grip >= 1 && car.stats.grip <= 10);
    assert.ok(car.stats.armor >= 1 && car.stats.armor <= 10);
    assert.ok(car.stats.impact >= 1 && car.stats.impact <= 10);

    const ign = getCarIgnitionProfile(car.id);
    assert.ok(ign.peakHz > ign.startHz, `Invalid ignition profile for ${car.id}`);
  }

  // Every track (17 Campaign + 3 Bonus) resolves config and horizon sky palette
  for (const sid of STAGE_ORDER) {
    const cfg = getTrackConfig(sid);
    assert.equal(cfg.id, sid);
    assert.ok(getHorizonSkyPalette(sid));
  }
  for (const bid of BONUS_TRACK_ORDER) {
    const cfg = getTrackConfig(bid);
    assert.equal(cfg.id, bid);
    assert.ok(cfg.boss && cfg.boss.name && cfg.boss.maxHp >= 450);
    assert.ok(getHorizonSkyPalette(bid));
  }
});

test('Zero real-world car brand or copyrighted vehicle names exist across all 31 cars and 25 rival bosses', () => {
  for (const car of ALL_CARS) {
    const text = `${car.id} ${car.name} ${car.tagline} ${car.perkText}`;
    for (const pattern of FORBIDDEN_REAL_BRANDS) {
      assert.equal(
        pattern.test(text),
        false,
        `Forbidden brand pattern ${pattern} matched car ${car.id}: "${text}"`
      );
    }
  }
  for (const sid of STAGE_ORDER) {
    const boss = RIVAL_BOSSES[sid];
    const text = `${boss.name} ${boss.carName}`;
    for (const pattern of FORBIDDEN_REAL_BRANDS) {
      assert.equal(
        pattern.test(text),
        false,
        `Forbidden brand pattern ${pattern} matched rival stage ${sid}: "${text}"`
      );
    }
  }
});

test('Base 6 cars start unlocked while all 25 Legendary cars and 5 Special tracks start locked', () => {
  const empty = createEmptyUnlockState();
  for (const base of CAR_ROSTER) {
    assert.equal(isCarUnlocked(base.id, empty), true);
  }
  for (const leg of LEGENDARY_CAR_ROSTER) {
    assert.equal(isCarUnlocked(leg.id, empty), false);
  }
  for (const bid of BONUS_TRACK_ORDER) {
    assert.equal(isBonusTrackUnlocked(bid, empty), false);
  }
});

test('evaluateUnlocks deterministically unlocks all 25 Legendary Cars and 5 Special Tracks', () => {
  let state = createEmptyUnlockState();
  const stats = createEmptyCareerStats();

  // Stage-specific unlocks & takedown/speed/police milestones
  stats.takedownsAndPileups = 75;
  stats.maxSpeedKmh = 435;
  stats.rivalsDefeated = 7;
  stats.nemesesDefeated = 3;

  // Clear all 25 campaign sectors + 5 Time Attack ghosts + police feats
  for (const sid of STAGE_ORDER) {
    const res = evaluateUnlocks(state, {
      stats,
      clearedStageId: sid as StageId,
      escapedPolice3Stars: sid === 1,
      survivedPolice5Stars60s: sid === 2,
      timeAttackGhostBeatenDelta: sid <= 5 ? 1 : 0,
    });
    state = res.state;
  }

  // All 3 bonus tracks should now be unlocked
  for (const bid of BONUS_TRACK_ORDER) {
    assert.equal(isBonusTrackUnlocked(bid, state), true, `Expected bonus track ${bid} unlocked`);
  }

  // Golden Apex unlocked by clearing all 25 campaign sectors, Omega Prototype still locked until 3 bonus tracks cleared
  assert.equal(isCarUnlocked('golden_apex', state), true);
  assert.equal(isCarUnlocked('omega_prototype', state), false);

  // Clear all 3 bonus tracks
  for (const bid of BONUS_TRACK_ORDER) {
    const res = evaluateUnlocks(state, {
      stats,
      clearedBonusTrackId: bid,
    });
    state = res.state;
  }

  // Now all 25 Legendary Cars must be unlocked (including apex_tricolor from Special 30)!
  assert.equal(state.unlockedCars.length, 25);
  assert.equal(isCarUnlocked('apex_tricolor', state), true);
  for (const legId of LEGENDARY_CAR_IDS) {
    assert.equal(isCarUnlocked(legId, state), true, `Expected legendary car ${legId} unlocked`);
  }
});

test('Defeating any Special Nemesis boss (b1..b5) immediately unlocks its Legendary prize car', () => {
  const stats = createEmptyCareerStats();
  const expectedBySpecial: Record<(typeof BONUS_TRACK_ORDER)[number], string> = {
    b1: 'hyperion_2099',
    b2: 'chrono_85',
    b3: 'diablo_canyon_gt',
    b4: 'siberia_rally_pro',
    b5: 'apex_tricolor',
    rio_de_janeiro: 'apex_tricolor',
  };

  for (const bid of BONUS_TRACK_ORDER) {
    const res = evaluateUnlocks(createEmptyUnlockState(), {
      stats,
      defeatedSpecialBossTrackId: bid,
    });
    const expectedCar = expectedBySpecial[bid];
    assert.ok(
      res.newlyUnlockedCars.includes(expectedCar as (typeof LEGENDARY_CAR_IDS)[number]),
      `Expected defeating ${bid} Nemesis to unlock ${expectedCar}`
    );
    assert.ok(res.state.defeatedSpecialBossTracks?.includes(bid));
  }
});

test('apex96_unlocks storage round-trip persists and resets cleanly', () => {
  const store = createMemoryStorage();
  const initial = loadUnlockState(store);
  assert.equal(initial.unlockedCars.length, 0);

  const stats = createEmptyCareerStats();
  stats.takedownsAndPileups = 20;
  const evalRes = evaluateUnlocks(initial, { stats, clearedStageId: 1 });
  assert.ok(evalRes.newlyUnlockedCars.includes('blackbird_v8'));
  assert.ok(evalRes.newlyUnlockedCars.includes('countach_lp88'));
  assert.ok(evalRes.newlyUnlockedBonusTracks.includes('b1'));

  saveUnlockState(evalRes.state, store);
  assert.ok(store.getItem(UNLOCKS_STORAGE_KEY), 'apex96_unlocks key must be written');

  const reloaded = loadUnlockState(store);
  assert.deepEqual(reloaded.unlockedCars, evalRes.state.unlockedCars);
  assert.deepEqual(reloaded.unlockedBonusTracks, ['b1']);

  const cleared = resetUnlockState(store);
  assert.equal(cleared.unlockedCars.length, 0);
  assert.equal(cleared.unlockedBonusTracks.length, 0);
  assert.equal(loadUnlockState(store).unlockedCars.length, 0);
});
