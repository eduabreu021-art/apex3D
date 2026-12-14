import { CarId } from './types';

export const TITLE_BPM = 112;
export const TITLE_STEP_DURATION_SEC = 60 / TITLE_BPM / 4;
export const TITLE_TO_RACE_CROSSFADE_SEC = 0.5;

export const RACE_BPM = 136;
export const RACE_STEP_DURATION_SEC = 60 / RACE_BPM / 4;
export const RACE_SECTION_A_STEPS = 128; // 8 bars * 16 steps
export const RACE_SECTION_B_STEPS = 128; // 8 bars * 16 steps
export const RACE_BREAK_STEPS = 64; // 4 bars * 16 steps
export const RACE_TOTAL_STEPS = RACE_SECTION_A_STEPS + RACE_SECTION_B_STEPS + RACE_BREAK_STEPS; // 320 steps

export type RaceArrangementSection = 'A' | 'B' | 'break';

export function getRaceArrangementSection(stepIdx: number): RaceArrangementSection {
  const s = ((stepIdx % RACE_TOTAL_STEPS) + RACE_TOTAL_STEPS) % RACE_TOTAL_STEPS;
  if (s < RACE_SECTION_A_STEPS) return 'A';
  if (s < RACE_SECTION_A_STEPS + RACE_SECTION_B_STEPS) return 'B';
  return 'break';
}

export function isRaceDropStep(stepIdx: number): boolean {
  const s = ((stepIdx % RACE_TOTAL_STEPS) + RACE_TOTAL_STEPS) % RACE_TOTAL_STEPS;
  return s === 0;
}

export interface SectorSynthProfile {
  semitoneShift: number;
  pitchRatio: number;
  leadWave: OscillatorType;
  leadCutoffBase: number;
  arpWave: OscillatorType;
  arpGainScale: number;
}

const SECTOR_PROFILES: Omit<SectorSynthProfile, 'pitchRatio'>[] = [
  { semitoneShift: 0, leadWave: 'triangle', leadCutoffBase: 1720, arpWave: 'triangle', arpGainScale: 0.98 },
  { semitoneShift: 2, leadWave: 'sawtooth', leadCutoffBase: 1850, arpWave: 'triangle', arpGainScale: 1.05 },
  { semitoneShift: 3, leadWave: 'sawtooth', leadCutoffBase: 1880, arpWave: 'triangle', arpGainScale: 1.05 },
  { semitoneShift: -2, leadWave: 'sawtooth', leadCutoffBase: 1760, arpWave: 'triangle', arpGainScale: 1.0 },
  { semitoneShift: 1, leadWave: 'triangle', leadCutoffBase: 1820, arpWave: 'triangle', arpGainScale: 1.04 },
  { semitoneShift: -1, leadWave: 'sawtooth', leadCutoffBase: 1780, arpWave: 'triangle', arpGainScale: 1.0 },
  { semitoneShift: 2, leadWave: 'triangle', leadCutoffBase: 1860, arpWave: 'triangle', arpGainScale: 1.05 },
  { semitoneShift: 0, leadWave: 'sawtooth', leadCutoffBase: 1900, arpWave: 'triangle', arpGainScale: 1.06 },
];

export function getSectorSynthProfile(sector: number): SectorSynthProfile {
  const idx = Math.max(0, Math.floor(sector) - 1) % SECTOR_PROFILES.length;
  const p = SECTOR_PROFILES[idx];
  return {
    ...p,
    pitchRatio: Math.pow(2, p.semitoneShift / 12),
  };
}

export interface WantedBrightnessProfile {
  cutoffScale: number;
  hatScale: number;
  intensityActive: boolean;
}

export function getWantedFilterScale(wantedLevel: number, policeActive = false): WantedBrightnessProfile {
  const clamped = Math.max(1, Math.min(5, Math.floor(wantedLevel || 1)));
  if (clamped >= 3) {
    const extra = clamped - 3;
    return {
      cutoffScale: 1.12 + extra * 0.06,
      hatScale: 1.08 + extra * 0.06,
      intensityActive: true,
    };
  }
  if (policeActive) {
    return {
      cutoffScale: 1.06,
      hatScale: 1.05,
      intensityActive: true,
    };
  }
  return {
    cutoffScale: 1.0,
    hatScale: 1.0,
    intensityActive: false,
  };
}

export function shouldTriggerExhaustPop(toGear: 'LO' | 'HI', rpm: number): boolean {
  return toGear === 'HI' && rpm >= 0.62;
}

export interface CarIgnitionProfile {
  clickHz: number;
  startHz: number;
  peakHz: number;
  wave: OscillatorType;
}

export const CAR_IGNITION_PROFILES: Record<CarId, CarIgnitionProfile> = {
  // 6 Base
  apex_gt96: { clickHz: 880, startHz: 76, peakHz: 148, wave: 'sawtooth' },
  torino_turbo: { clickHz: 960, startHz: 86, peakHz: 168, wave: 'triangle' },
  vulcan_v6: { clickHz: 820, startHz: 68, peakHz: 136, wave: 'sawtooth' },
  interceptor_rs: { clickHz: 840, startHz: 74, peakHz: 152, wave: 'sawtooth' },
  ironclad_4x4: { clickHz: 600, startHz: 48, peakHz: 92, wave: 'sawtooth' },
  cobra_s200: { clickHz: 1040, startHz: 94, peakHz: 188, wave: 'triangle' },
  // 24 Legendary
  blackbird_v8: { clickHz: 620, startHz: 50, peakHz: 96, wave: 'sawtooth' },
  chrono_85: { clickHz: 1180, startHz: 92, peakHz: 210, wave: 'triangle' },
  shadow_2000: { clickHz: 1080, startHz: 80, peakHz: 165, wave: 'triangle' },
  champs_53: { clickHz: 940, startHz: 88, peakHz: 156, wave: 'square' },
  dominator_rt: { clickHz: 590, startHz: 46, peakHz: 90, wave: 'sawtooth' },
  ecto_59: { clickHz: 720, startHz: 58, peakHz: 120, wave: 'sawtooth' },
  akina_86: { clickHz: 980, startHz: 86, peakHz: 174, wave: 'square' },
  midnight_devil_z: { clickHz: 860, startHz: 72, peakHz: 158, wave: 'sawtooth' },
  silverstone_f1: { clickHz: 1140, startHz: 102, peakHz: 220, wave: 'sawtooth' },
  countach_lp88: { clickHz: 920, startHz: 82, peakHz: 178, wave: 'sawtooth' },
  testa_rossa_89: { clickHz: 960, startHz: 84, peakHz: 182, wave: 'sawtooth' },
  autobahn_konig: { clickHz: 760, startHz: 64, peakHz: 134, wave: 'sawtooth' },
  war_rig_v8: { clickHz: 520, startHz: 40, peakHz: 78, wave: 'sawtooth' },
  cyber_katana: { clickHz: 1200, startHz: 96, peakHz: 224, wave: 'triangle' },
  havana_cruiser_59: { clickHz: 680, startHz: 56, peakHz: 108, wave: 'sawtooth' },
  siberia_rally_pro: { clickHz: 940, startHz: 80, peakHz: 164, wave: 'square' },
  enforcer_swat: { clickHz: 700, startHz: 58, peakHz: 118, wave: 'sawtooth' },
  golias_monster: { clickHz: 490, startHz: 38, peakHz: 74, wave: 'sawtooth' },
  phantom_lmp: { clickHz: 1120, startHz: 98, peakHz: 215, wave: 'sawtooth' },
  diablo_canyon_gt: { clickHz: 880, startHz: 76, peakHz: 176, wave: 'sawtooth' },
  hyperion_2099: { clickHz: 1280, startHz: 110, peakHz: 260, wave: 'triangle' },
  golden_apex: { clickHz: 1020, startHz: 84, peakHz: 178, wave: 'sawtooth' },
  nemesis_x1: { clickHz: 780, startHz: 66, peakHz: 148, wave: 'sawtooth' },
  omega_prototype: { clickHz: 1240, startHz: 104, peakHz: 242, wave: 'sawtooth' },
  apex_tricolor: { clickHz: 1120, startHz: 94, peakHz: 218, wave: 'sawtooth' },
};

export function getCarIgnitionProfile(carId: CarId): CarIgnitionProfile {
  return CAR_IGNITION_PROFILES[carId] ?? CAR_IGNITION_PROFILES.apex_gt96;
}

export function generatePinkNoiseSamples(length: number, rng: () => number = Math.random): Float32Array {
  const out = new Float32Array(length);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = rng() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    out[i] = Math.max(-1, Math.min(1, pink * 0.11));
  }
  return out;
}

export interface TitleFmBassParams {
  carrierHz: number;
  modHz: number;
  modIndexStart: number;
  modIndexEnd: number;
  filterStartHz: number;
  filterEndHz: number;
}

export function getTitleFmBassParams(bassFreq: number): TitleFmBassParams {
  const safeHz = Math.max(28, bassFreq);
  return {
    carrierHz: safeHz,
    modHz: safeHz * 2,
    modIndexStart: safeHz * 1.35,
    modIndexEnd: Math.max(4, safeHz * 0.12),
    filterStartHz: 420,
    filterEndHz: 145,
  };
}
