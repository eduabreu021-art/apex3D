import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RACE_BREAK_STEPS,
  RACE_SECTION_A_STEPS,
  RACE_SECTION_B_STEPS,
  RACE_TOTAL_STEPS,
  TITLE_BPM,
  TITLE_STEP_DURATION_SEC,
  TITLE_TO_RACE_CROSSFADE_SEC,
  generatePinkNoiseSamples,
  getCarIgnitionProfile,
  getRaceArrangementSection,
  getSectorSynthProfile,
  getTitleFmBassParams,
  getWantedFilterScale,
  isRaceDropStep,
  shouldTriggerExhaustPop,
} from './audioTheory';
import { CAR_ROSTER } from './stages';

test('Title theme locks at 112 BPM with 0.5s crossfade and race arrangement cycles A -> B -> Break -> Drop', () => {
  assert.equal(TITLE_BPM, 112);
  assert.ok(Math.abs(TITLE_STEP_DURATION_SEC - 60 / 112 / 4) < 1e-9);
  assert.equal(TITLE_TO_RACE_CROSSFADE_SEC, 0.5);

  const fmBass = getTitleFmBassParams(55.0);
  assert.equal(fmBass.carrierHz, 55.0);
  assert.equal(fmBass.modHz, 110.0);
  assert.ok(fmBass.modIndexStart > fmBass.modIndexEnd);
  assert.ok(fmBass.filterStartHz > fmBass.filterEndHz);

  assert.equal(RACE_SECTION_A_STEPS, 128);
  assert.equal(RACE_SECTION_B_STEPS, 128);
  assert.equal(RACE_BREAK_STEPS, 64);
  assert.equal(RACE_TOTAL_STEPS, 320);

  assert.equal(getRaceArrangementSection(0), 'A');
  assert.equal(getRaceArrangementSection(127), 'A');
  assert.equal(getRaceArrangementSection(128), 'B');
  assert.equal(getRaceArrangementSection(255), 'B');
  assert.equal(getRaceArrangementSection(256), 'break');
  assert.equal(getRaceArrangementSection(319), 'break');
  assert.equal(getRaceArrangementSection(320), 'A');

  assert.equal(isRaceDropStep(0), true);
  assert.equal(isRaceDropStep(320), true);
  assert.equal(isRaceDropStep(256), false);
});

test('Sector progression evolves synth scale/timbre and Wanted >=3 boosts brightness filter', () => {
  const s1 = getSectorSynthProfile(1);
  const s2 = getSectorSynthProfile(2);
  const s3 = getSectorSynthProfile(3);
  assert.notEqual(s1.semitoneShift, s2.semitoneShift);
  assert.notEqual(s2.semitoneShift, s3.semitoneShift);
  assert.ok(s2.leadCutoffBase > s1.leadCutoffBase);

  // Stage 2 (Zona Portuária) golden reference is preserved identically
  assert.equal(s2.semitoneShift, 2);
  assert.equal(s2.leadWave, 'sawtooth');
  assert.equal(s2.leadCutoffBase, 1850);
  assert.equal(s2.arpWave, 'triangle');
  assert.equal(s2.arpGainScale, 1.05);

  // All 8 sectors stay in warm mid-octave range without shrill square/high-cutoff frequencies
  for (let sec = 1; sec <= 8; sec++) {
    const prof = getSectorSynthProfile(sec);
    assert.ok(prof.semitoneShift >= -2 && prof.semitoneShift <= 3, `Sector ${sec} semitone out of warm range`);
    assert.ok(prof.leadCutoffBase >= 1700 && prof.leadCutoffBase <= 1900, `Sector ${sec} cutoff out of Stage 2 range`);
    assert.ok(prof.leadWave === 'sawtooth' || prof.leadWave === 'triangle', `Sector ${sec} leadWave must be warm`);
    assert.equal(prof.arpWave, 'triangle', `Sector ${sec} arpWave must be smooth triangle`);
  }

  const w1 = getWantedFilterScale(1, false);
  const w3 = getWantedFilterScale(3, true);
  const w5 = getWantedFilterScale(5, true);
  assert.equal(w1.intensityActive, false);
  assert.equal(w1.cutoffScale, 1);
  assert.equal(w3.intensityActive, true);
  assert.ok(w3.cutoffScale > w1.cutoffScale);
  assert.ok(w5.cutoffScale > w3.cutoffScale);
  assert.ok(w5.cutoffScale <= 1.25);
});

test('Exhaust pop triggers only on high-RPM LO->HI shift, all 6 cars have ignition profiles, and pink noise is bounded', () => {
  assert.equal(shouldTriggerExhaustPop('HI', 0.85), true);
  assert.equal(shouldTriggerExhaustPop('HI', 0.62), true);
  assert.equal(shouldTriggerExhaustPop('HI', 0.35), false);
  assert.equal(shouldTriggerExhaustPop('LO', 0.95), false);

  const pitches = new Set<number>();
  for (const car of CAR_ROSTER) {
    const prof = getCarIgnitionProfile(car.id);
    assert.ok(prof.peakHz > prof.startHz);
    pitches.add(prof.startHz);
  }
  assert.equal(pitches.size, CAR_ROSTER.length);

  const pink = generatePinkNoiseSamples(1024);
  assert.equal(pink.length, 1024);
  let maxAbs = 0;
  let nonZero = 0;
  for (let i = 0; i < pink.length; i++) {
    const a = Math.abs(pink[i]);
    if (a > maxAbs) maxAbs = a;
    if (a > 0) nonZero++;
  }
  assert.ok(maxAbs <= 1 && maxAbs > 0.05);
  assert.ok(nonZero > 900);
});
