import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCarNitroRating,
  createEmptyStageRecords,
  DIFFICULTY_OPTIONS,
  GAME_MODE_OPTIONS,
  getFirstSelectableStage,
  isStageUnlockedForMode,
  MENU_STEP_ORDER,
  nextMenuStep,
  prevMenuStep,
} from './menuState';
import { CAR_ROSTER, CAR_SPECS, STAGE_ORDER } from './stages';

test('menu step order cycles cleanly forward and backward without wrapping off ends', () => {
  assert.deepEqual(MENU_STEP_ORDER, ['title', 'mode', 'garage', 'track']);
  assert.equal(nextMenuStep('title'), 'mode');
  assert.equal(nextMenuStep('mode'), 'garage');
  assert.equal(nextMenuStep('garage'), 'track');
  assert.equal(nextMenuStep('track'), 'track');

  assert.equal(prevMenuStep('track'), 'garage');
  assert.equal(prevMenuStep('garage'), 'mode');
  assert.equal(prevMenuStep('mode'), 'title');
  assert.equal(prevMenuStep('title'), 'title');
});

test('game mode and difficulty options map cleanly to internal game ids', () => {
  assert.deepEqual(
    GAME_MODE_OPTIONS.map((m) => m.id),
    ['arcade', 'takedown', 'endless', 'time_attack']
  );
  assert.deepEqual(
    GAME_MODE_OPTIONS.map((m) => m.label),
    ['CAMPANHA', 'PERSEGUIÇÃO', 'FUGA INFINITA', 'TIME ATTACK']
  );

  assert.deepEqual(
    DIFFICULTY_OPTIONS.map((d) => ({ id: d.id, label: d.label })),
    [
      { id: 'easy', label: 'NOVATO' },
      { id: 'medium', label: 'RUA (NORMAL)' },
      { id: 'hard', label: 'PRO (EXTREMO)' },
    ]
  );
});

test('computeCarNitroRating returns valid 1..10 LED bars and ranks Vulcan/Torino above Ironclad', () => {
  for (const car of CAR_ROSTER) {
    const rating = computeCarNitroRating(car);
    assert.ok(rating >= 5 && rating <= 10, `Expected 5..10 rating for ${car.id}, got ${rating}`);
  }
  assert.ok(
    computeCarNitroRating(CAR_SPECS.vulcan_v6) >= computeCarNitroRating(CAR_SPECS.ironclad_4x4)
  );
  assert.ok(
    computeCarNitroRating(CAR_SPECS.torino_turbo) >= computeCarNitroRating(CAR_SPECS.ironclad_4x4)
  );
});

test('stage unlock rules enforce 5-Act campaign and takedown unlocks while endless/time_attack unlock all 25', () => {
  assert.equal(isStageUnlockedForMode(1, 'arcade', 1, 1), true);
  assert.equal(isStageUnlockedForMode(2, 'arcade', 1, 3), false);
  assert.equal(isStageUnlockedForMode(3, 'arcade', 3, 1), true);
  // Rank 5 unlocks end of Act I (Stage 5); Rank 6 unlocks Act II opener (Stage 6)
  assert.equal(isStageUnlockedForMode(5, 'arcade', 5, 1), true);
  assert.equal(isStageUnlockedForMode(6, 'arcade', 5, 1), false);
  assert.equal(isStageUnlockedForMode(6, 'arcade', 6, 1), true);
  assert.equal(isStageUnlockedForMode(11, 'arcade', 10, 1), false);
  assert.equal(isStageUnlockedForMode(11, 'arcade', 11, 1), true);

  assert.equal(isStageUnlockedForMode(2, 'takedown', 1, 2), true);
  assert.equal(isStageUnlockedForMode(3, 'takedown', 8, 2), false);

  for (const stage of STAGE_ORDER) {
    assert.equal(isStageUnlockedForMode(stage, 'endless', 1, 1), true);
    assert.equal(isStageUnlockedForMode(stage, 'time_attack', 1, 1), true);
  }

  assert.equal(getFirstSelectableStage(5, 'arcade', 3, 1), 3);
  assert.equal(getFirstSelectableStage(2, 'takedown', 1, 4), 2);
  assert.equal(getFirstSelectableStage(6, 'takedown', 1, 4), 4);
  assert.equal(getFirstSelectableStage(25, 'endless', 1, 1), 25);
  assert.equal(getFirstSelectableStage(25, 'time_attack', 1, 1), 25);
});

test('createEmptyStageRecords initializes all 25 stages to 0', () => {
  const empty = createEmptyStageRecords();
  assert.equal(Object.keys(empty).length, 25);
  for (const sid of STAGE_ORDER) {
    assert.equal(empty[sid], 0);
  }
});
