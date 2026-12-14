// Real-time 16-bit SNES Web Audio API Synthesizer (Top Gear / Synthwave Aesthetic)
// Hardware-clock lookahead BGM scheduler driven strictly by audioCtx.currentTime,
// 115 BPM title theme with 0.5s crossfade, 20-bar A -> B -> Break -> Drop race arrangement,
// warm low-passed engine rumble, LO->HI double exhaust backfire + blow-off, and continuous pink-noise Nitro turbine.

import {
  RACE_STEP_DURATION_SEC,
  RACE_TOTAL_STEPS,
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
import { CarId } from './types';

export type EngineSoundProfile = 'vtec_na' | 'turbo_4cyl' | 'inline6_gt' | 'rotary';

export interface RadioTrack {
  title: string;
  url: string;
  isLocal?: boolean;
}

export interface RadioStateSnapshot {
  tracks: RadioTrack[];
  currentIndex: number;
  currentTitle: string | null;
  isPlaying: boolean;
  hasTracks: boolean;
  hasLocalTracks: boolean;
  bgmMuted: boolean;
  engineMuted: boolean;
  trackChangeSeq: number;
}

// Lista de faixas embutidas em public/audio/ (pronta para URLs relativas como '/audio/faixa.mp3')
export const BUNDLED_TRACKS: { title: string; url: string }[] = [];

// Alias mantido para compatibilidade com faixas externas diretas (.mp3)
export const DEFAULT_RADIO_TRACKS: { title: string; url: string }[] = [];

const VALID_AUDIO_EXT_RE = /\.(mp3|m4a|ogg|wav|aac|flac)$/i;
const RADIO_DB_NAME = 'jdm_radio_db';
const RADIO_DB_VERSION = 1;
const RADIO_DB_STORE = 'tracks';

interface PersistedRadioRecord {
  name: string;
  blob: Blob;
}

export function isValidAudioFile(file: File | null | undefined): file is File {
  if (!file) return false;
  if (typeof file.type === 'string' && file.type.toLowerCase().startsWith('audio/')) {
    return true;
  }
  return typeof file.name === 'string' && VALID_AUDIO_EXT_RE.test(file.name);
}

function openRadioDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(RADIO_DB_NAME, RADIO_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(RADIO_DB_STORE)) {
          db.createObjectStore(RADIO_DB_STORE, { autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveRadioTracksToDb(records: PersistedRadioRecord[]): Promise<void> {
  const db = await openRadioDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(RADIO_DB_STORE, 'readwrite');
      const store = tx.objectStore(RADIO_DB_STORE);
      store.clear();
      for (const rec of records) {
        store.add({ name: rec.name, blob: rec.blob });
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // Ignore
      }
      resolve();
    }
  });
}

async function loadRadioTracksFromDb(): Promise<PersistedRadioRecord[]> {
  const db = await openRadioDatabase();
  if (!db) return [];
  return new Promise<PersistedRadioRecord[]>((resolve) => {
    try {
      const tx = db.transaction(RADIO_DB_STORE, 'readonly');
      const store = tx.objectStore(RADIO_DB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const raw = Array.isArray(req.result) ? req.result : [];
        const valid: PersistedRadioRecord[] = [];
        for (const item of raw) {
          if (item && typeof item.name === 'string' && item.blob instanceof Blob) {
            valid.push({ name: item.name, blob: item.blob });
          }
        }
        db.close();
        resolve(valid);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      try {
        db.close();
      } catch {
        // Ignore
      }
      resolve([]);
    }
  });
}

async function clearRadioTracksFromDb(): Promise<void> {
  const db = await openRadioDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(RADIO_DB_STORE, 'readwrite');
      tx.objectStore(RADIO_DB_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // Ignore
      }
      resolve();
    }
  });
}

export function getEngineSoundProfileForCar(carId: CarId): EngineSoundProfile {
  switch (carId) {
    case 'apex_gt96':
      return 'vtec_na';
    case 'torino_turbo':
    case 'interceptor_rs':
    case 'siberia_rally_pro':
    case 'chrono_85':
    case 'akina_86':
      return 'turbo_4cyl';
    case 'midnight_devil_z':
    case 'vulcan_v6':
    case 'cobra_s200':
    case 'autobahn_konig':
    case 'shadow_2000':
      return 'inline6_gt';
    case 'cyber_katana':
    case 'silverstone_f1':
    case 'countach_lp88':
    case 'testa_rossa_89':
      return 'rotary';
    default:
      return 'vtec_na';
  }
}

function cleanTrackTitle(rawName: string): string {
  const withoutExt = rawName.replace(/\.[a-z0-9]{2,5}$/i, '');
  const normalized = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return normalized.length > 0 ? normalized : 'FAIXA LOCAL';
}

export class ArcadeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private engineMuteGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private bgmLowpassFilter: BiquadFilterNode | null = null;
  private titleBgmGain: GainNode | null = null;
  private raceBgmGain: GainNode | null = null;

  // Modular Procedural Engine Bus (all nodes pre-allocated once on unlock -> zero per-frame alloc)
  private engineProfile: EngineSoundProfile = 'vtec_na';
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineOscVtec: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineSubFilter: BiquadFilterNode | null = null;
  private engineOscBGain: GainNode | null = null;
  private engineTextureSrc: AudioBufferSourceNode | null = null;
  private engineTextureFilter: BiquadFilterNode | null = null;
  private engineTextureGain: GainNode | null = null;
  private engineVtecFilter: BiquadFilterNode | null = null;
  private engineVtecGain: GainNode | null = null;
  private engineSubGain: GainNode | null = null;
  private engineDrive: WaveShaperNode | null = null;
  private engineBodyEq: BiquadFilterNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private smoothedThrottleLoad = 1;
  private lastOverrunPopMs = 0;

  // Turbo Spool Bus (active on 'turbo_4cyl' profile)
  private turboWhineOsc: OscillatorNode | null = null;
  private turboWhineFilter: BiquadFilterNode | null = null;
  private turboWhineGain: GainNode | null = null;
  private turboBoostLevel = 0;
  private prevThrottleActive = true;
  private lastBovMs = 0;

  // Continuous Tire Squeal Bus (pre-allocated looping white noise -> bandpass -> gain)
  private tireNoiseSrc: AudioBufferSourceNode | null = null;
  private tireBandpass: BiquadFilterNode | null = null;
  private tireLowpass: BiquadFilterNode | null = null;
  private tireSquealGain: GainNode | null = null;

  // Continuous Nitro Turbine Bus (pink noise sweep + turbine harmonic + reinforced sub-bass)
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private nosNoiseSrc: AudioBufferSourceNode | null = null;
  private nosFilter: BiquadFilterNode | null = null;
  private nosTurbineOsc: OscillatorNode | null = null;
  private nosTurbineFilter: BiquadFilterNode | null = null;
  private nosTurbineGain: GainNode | null = null;
  private nosSubOsc: OscillatorNode | null = null;
  private nosSubGain: GainNode | null = null;
  private nosMasterGain: GainNode | null = null;
  private nosActiveSinceMs = 0;

  // Radio Player Bus (single persistent HTMLAudioElement -> MediaElementAudioSourceNode -> Lowpass -> Gain -> Master)
  private radioAudio: HTMLAudioElement | null = null;
  private radioSourceNode: MediaElementAudioSourceNode | null = null;
  private radioLowpassFilter: BiquadFilterNode | null = null;
  private radioGain: GainNode | null = null;
  private radioTracks: RadioTrack[] = [];
  private radioIndex = 0;
  private radioIsPlaying = false;
  private radioTrackChangeSeq = 0;
  private radioConsecutiveErrors = 0;
  private hasUserLoadedTracksThisSession = false;
  private disposed = false;
  private localObjectUrls: string[] = [];
  private radioListeners: Set<(snapshot: RadioStateSnapshot) => void> = new Set();
  private isMusicMuffled = false;
  private firstTouchBound = false;

  private noiseBuffer: AudioBuffer | null = null;
  private titleTimerId: number | null = null;
  private raceTimerId: number | null = null;
  private titleFadeTimerId: number | null = null;
  private titleStep = 0;
  private raceStep = 0;
  private nextTitleTime = 0;
  private nextRaceTime = 0;
  private activeTitleSources: Set<AudioScheduledSourceNode> = new Set();
  private activeRaceSources: Set<AudioScheduledSourceNode> = new Set();
  private lastLowFuelPulse = 0;

  private raceSector = 1;
  private raceWantedLevel = 1;
  private racePoliceActive = false;

  public bgmMuted = false;
  public sfxMuted = false;
  public engineMuted = false;
  private initialized = false;
  private running = false;
  private bgmMode: 'race' | 'title' | null = null;

  private readonly handleFirstUserGesture = (): void => {
    this.unlock();
    if (this.ctx && this.ctx.state === 'running') {
      this.unbindFirstTouchUnlock();
    }
  };

  constructor() {
    this.radioTracks = this.getFallbackBundledTracks();
    this.bindFirstTouchUnlock();
    void this.hydratePersistedRadioTracks();
  }

  private getFallbackBundledTracks(): RadioTrack[] {
    const merged = [...BUNDLED_TRACKS, ...DEFAULT_RADIO_TRACKS];
    return merged.map((track) => ({
      title: track.title,
      url: track.url,
      isLocal: false,
    }));
  }

  private bindFirstTouchUnlock(): void {
    if (this.firstTouchBound || typeof window === 'undefined') return;
    this.firstTouchBound = true;
    window.addEventListener('pointerdown', this.handleFirstUserGesture, { passive: true });
    window.addEventListener('touchstart', this.handleFirstUserGesture, { passive: true });
  }

  private unbindFirstTouchUnlock(): void {
    if (!this.firstTouchBound || typeof window === 'undefined') return;
    this.firstTouchBound = false;
    window.removeEventListener('pointerdown', this.handleFirstUserGesture);
    window.removeEventListener('touchstart', this.handleFirstUserGesture);
  }

  private createWarmSaturationCurve(amount = 2.6): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
    const curve = new Float32Array(buffer);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      // Subtle asymmetric tube/manifold warmth adds even harmonics so the engine sounds fuller and less buzzy
      const shaped = x >= 0 ? Math.tanh(x * amount) : Math.tanh(x * (amount * 0.84)) * 0.96;
      curve[i] = shaped / Math.tanh(amount);
    }
    return curve;
  }

  private ensureRadioAudioElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.radioAudio) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.loop = false;
      el.muted = this.bgmMuted;
      el.onended = () => {
        if (this.radioTracks.length > 0) {
          this.nextRadioTrack();
        } else {
          this.radioIsPlaying = false;
          this.notifyRadioListeners();
        }
      };
      el.oncanplay = () => {
        this.radioConsecutiveErrors = 0;
      };
      el.onplay = () => {
        this.radioConsecutiveErrors = 0;
        this.radioIsPlaying = true;
        this.notifyRadioListeners();
      };
      el.onpause = () => {
        if (!el.ended) {
          this.radioIsPlaying = false;
          this.notifyRadioListeners();
        }
      };
      el.onerror = () => {
        if (this.disposed || this.radioTracks.length === 0) return;
        // Skip corrupt/unreadable track automatically without stalling the radio
        this.radioConsecutiveErrors += 1;
        if (this.radioConsecutiveErrors < this.radioTracks.length) {
          this.radioIndex = (this.radioIndex + 1) % this.radioTracks.length;
          this.startCurrentRadioTrack(false);
        } else {
          this.radioIsPlaying = false;
          this.notifyRadioListeners();
        }
      };
      this.radioAudio = el;
    }

    // Connect MediaElementAudioSourceNode strictly ONCE for the lifetime of this persistent HTMLAudioElement
    if (this.ctx && this.radioLowpassFilter && !this.radioSourceNode) {
      try {
        this.radioSourceNode = this.ctx.createMediaElementSource(this.radioAudio);
        this.radioSourceNode.connect(this.radioLowpassFilter);
        // Volume & mute are now controlled via radioGain inside Web Audio graph
        this.radioAudio.muted = false;
      } catch {
        // Fallback if MediaElementSource cannot attach in a restricted environment
      }
    }
    return this.radioAudio;
  }

  private hasCustomRadioTracks(): boolean {
    return this.radioTracks.length > 0;
  }

  private getTargetBgmGain(): number {
    if (this.bgmMuted || this.hasCustomRadioTracks()) return 0;
    return this.isMusicMuffled ? 0.34 : 0.44;
  }

  private getTargetRadioGain(): number {
    if (this.bgmMuted) return 0;
    return this.isMusicMuffled ? 0.56 : 0.72;
  }

  private syncMusicBusLevels(): void {
    if (this.ctx) {
      const t = this.ctx.currentTime;
      const cutoff = this.isMusicMuffled ? 450 : 20000;
      if (this.bgmLowpassFilter) {
        this.bgmLowpassFilter.frequency.setTargetAtTime(cutoff, t, 0.075);
      }
      if (this.radioLowpassFilter) {
        this.radioLowpassFilter.frequency.setTargetAtTime(cutoff, t, 0.075);
      }
      if (this.bgmGain) {
        this.bgmGain.gain.setTargetAtTime(this.getTargetBgmGain(), t, 0.04);
      }
      if (this.radioGain) {
        this.radioGain.gain.setTargetAtTime(this.getTargetRadioGain(), t, 0.04);
      }
    }
    if (this.radioAudio && !this.radioSourceNode) {
      this.radioAudio.muted = this.bgmMuted;
      this.radioAudio.volume = this.isMusicMuffled ? 0.55 : 0.85;
    }
  }

  private applyEngineProfileOscillatorTypes(): void {
    if (!this.engineOscA || !this.engineOscB || !this.engineOscVtec || !this.engineSubOsc) return;
    if (this.engineProfile === 'vtec_na') {
      this.engineOscA.type = 'sawtooth';
      this.engineOscB.type = 'triangle';
      this.engineOscVtec.type = 'sawtooth';
      this.engineSubOsc.type = 'sine';
    } else if (this.engineProfile === 'turbo_4cyl') {
      this.engineOscA.type = 'triangle';
      this.engineOscB.type = 'sawtooth';
      this.engineOscVtec.type = 'triangle';
      this.engineSubOsc.type = 'sine';
    } else if (this.engineProfile === 'inline6_gt') {
      this.engineOscA.type = 'triangle';
      this.engineOscB.type = 'sine';
      this.engineOscVtec.type = 'triangle';
      this.engineSubOsc.type = 'sine';
    } else {
      // rotary
      this.engineOscA.type = 'sawtooth';
      this.engineOscB.type = 'sawtooth';
      this.engineOscVtec.type = 'triangle';
      this.engineSubOsc.type = 'triangle';
    }
  }

  public setEngineProfile(profile: EngineSoundProfile): void {
    if (this.engineProfile === profile) return;
    this.engineProfile = profile;
    this.turboBoostLevel = 0;
    this.applyEngineProfileOscillatorTypes();
  }

  public setEngineProfileForCar(carId: CarId): void {
    this.setEngineProfile(getEngineSoundProfileForCar(carId));
  }

  public getEngineProfile(): EngineSoundProfile {
    return this.engineProfile;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      // Master compressor / limiter ceiling so simultaneous SFX + BGM never clip
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.14;
      compressor.connect(this.ctx.destination);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.72;
      this.masterGain.connect(compressor);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxMuted ? 0 : 0.78;
      this.sfxGain.connect(this.masterGain);

      this.engineMuteGain = this.ctx.createGain();
      this.engineMuteGain.gain.value = this.engineMuted ? 0 : 1;
      this.engineMuteGain.connect(this.sfxGain);

      // Synth BGM bus routed through pause low-pass filter (450 Hz in pause, 20000 Hz in race)
      this.bgmLowpassFilter = this.ctx.createBiquadFilter();
      this.bgmLowpassFilter.type = 'lowpass';
      this.bgmLowpassFilter.frequency.value = this.isMusicMuffled ? 450 : 20000;
      this.bgmLowpassFilter.Q.value = 0.85;

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.getTargetBgmGain();
      this.bgmLowpassFilter.connect(this.bgmGain);
      this.bgmGain.connect(this.masterGain);

      this.titleBgmGain = this.ctx.createGain();
      this.titleBgmGain.gain.value = 1;
      this.titleBgmGain.connect(this.bgmLowpassFilter);

      this.raceBgmGain = this.ctx.createGain();
      this.raceBgmGain.gain.value = 1;
      this.raceBgmGain.connect(this.bgmLowpassFilter);

      // Dedicated Radio Player bus routed through pause low-pass filter (450 Hz in pause, 20000 Hz in race)
      this.radioLowpassFilter = this.ctx.createBiquadFilter();
      this.radioLowpassFilter.type = 'lowpass';
      this.radioLowpassFilter.frequency.value = this.isMusicMuffled ? 450 : 20000;
      this.radioLowpassFilter.Q.value = 0.85;

      this.radioGain = this.ctx.createGain();
      this.radioGain.gain.value = this.getTargetRadioGain();
      this.radioLowpassFilter.connect(this.radioGain);
      this.radioGain.connect(this.masterGain);

      // Shared white-noise buffer for filtered drums, blow-off, exhaust pops, tire squeal, whoosh, explosions
      const sampleRate = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sampleRate * 1.5, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // Dedicated 2s seamless looping pink-noise buffer for continuous Nitro turbine
      const pinkBuf = this.ctx.createBuffer(1, sampleRate * 2, sampleRate);
      const pinkChannel = pinkBuf.getChannelData(0);
      pinkChannel.set(generatePinkNoiseSamples(pinkChannel.length));
      this.pinkNoiseBuffer = pinkBuf;

      // Modular Procedural Engine chain:
      // 1) Engine block sub-bass layer -> warm low-pass
      // 2) Filtered mid-range combustion growl + pink-noise intake/exhaust texture -> asymmetric saturation -> peaking manifold body EQ -> dynamic low-pass
      // 3) Upper intake / exhaust resonance (VTEC crossover / Rotary / Inline-6 upper sheen)
      this.engineDrive = this.ctx.createWaveShaper();
      this.engineDrive.curve = this.createWarmSaturationCurve(2.8);
      this.engineDrive.oversample = '2x';

      this.engineBodyEq = this.ctx.createBiquadFilter();
      this.engineBodyEq.type = 'peaking';
      this.engineBodyEq.frequency.value = 260;
      this.engineBodyEq.Q.value = 1.15;
      this.engineBodyEq.gain.value = 4.8;

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 220;
      this.engineFilter.Q.value = 1.45;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOscA = this.ctx.createOscillator();
      this.engineOscA.frequency.value = 46;

      this.engineOscB = this.ctx.createOscillator();
      this.engineOscB.frequency.value = 92;
      this.engineOscB.detune.value = 4.5;

      this.engineOscVtec = this.ctx.createOscillator();
      this.engineOscVtec.frequency.value = 138;
      this.engineOscVtec.detune.value = -3.5;

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.frequency.value = 28;

      this.engineSubFilter = this.ctx.createBiquadFilter();
      this.engineSubFilter.type = 'lowpass';
      this.engineSubFilter.frequency.value = 145;
      this.engineSubFilter.Q.value = 0.9;

      this.engineOscBGain = this.ctx.createGain();
      this.engineOscBGain.gain.value = 0.36;

      // Subtle mechanical intake / combustion rasp texture (pink noise -> resonant bandpass)
      this.engineTextureFilter = this.ctx.createBiquadFilter();
      this.engineTextureFilter.type = 'bandpass';
      this.engineTextureFilter.frequency.value = 380;
      this.engineTextureFilter.Q.value = 1.5;

      this.engineTextureGain = this.ctx.createGain();
      this.engineTextureGain.gain.value = 0.08;

      this.engineTextureSrc = this.ctx.createBufferSource();
      this.engineTextureSrc.buffer = this.pinkNoiseBuffer;
      this.engineTextureSrc.loop = true;

      this.engineVtecFilter = this.ctx.createBiquadFilter();
      this.engineVtecFilter.type = 'bandpass';
      this.engineVtecFilter.frequency.value = 1280;
      this.engineVtecFilter.Q.value = 2.1;

      this.engineVtecGain = this.ctx.createGain();
      this.engineVtecGain.gain.value = 0;

      this.engineSubGain = this.ctx.createGain();
      this.engineSubGain.gain.value = 0.42;

      this.applyEngineProfileOscillatorTypes();

      // Mid-range combustion + texture -> saturation -> manifold body EQ -> dynamic low-pass -> engineGain
      this.engineOscA.connect(this.engineDrive);
      this.engineOscB.connect(this.engineOscBGain);
      this.engineOscBGain.connect(this.engineDrive);
      this.engineTextureSrc.connect(this.engineTextureFilter);
      this.engineTextureFilter.connect(this.engineTextureGain);
      this.engineTextureGain.connect(this.engineDrive);

      this.engineDrive.connect(this.engineBodyEq);
      this.engineBodyEq.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);

      // Dedicated engine-block sub-bass path (warm, tight chest rumble)
      this.engineSubOsc.connect(this.engineSubFilter);
      this.engineSubFilter.connect(this.engineSubGain);
      this.engineSubGain.connect(this.engineGain);

      // Upper intake / exhaust resonance branch (VTEC crossover / Rotary / Inline-6 upper sheen)
      this.engineOscVtec.connect(this.engineVtecFilter);
      this.engineVtecFilter.connect(this.engineVtecGain);
      this.engineVtecGain.connect(this.engineGain);

      this.engineGain.connect(this.engineMuteGain);

      this.engineOscA.start();
      this.engineOscB.start();
      this.engineOscVtec.start();
      this.engineSubOsc.start();
      this.engineTextureSrc.start();

      // Pre-allocated Turbo Spool whine oscillator (active for 'turbo_4cyl')
      this.turboWhineOsc = this.ctx.createOscillator();
      this.turboWhineOsc.type = 'sine';
      this.turboWhineOsc.frequency.value = 1600;
      this.turboWhineFilter = this.ctx.createBiquadFilter();
      this.turboWhineFilter.type = 'bandpass';
      this.turboWhineFilter.frequency.value = 1900;
      this.turboWhineFilter.Q.value = 3.2;
      this.turboWhineGain = this.ctx.createGain();
      this.turboWhineGain.gain.value = 0;
      this.turboWhineOsc.connect(this.turboWhineFilter);
      this.turboWhineFilter.connect(this.turboWhineGain);
      this.turboWhineGain.connect(this.engineMuteGain);
      this.turboWhineOsc.start();

      // Pre-allocated Continuous Drift Tire Squeal bus (zero per-frame allocations)
      this.tireBandpass = this.ctx.createBiquadFilter();
      this.tireBandpass.type = 'bandpass';
      this.tireBandpass.frequency.value = 1480;
      this.tireBandpass.Q.value = 4.6;

      this.tireLowpass = this.ctx.createBiquadFilter();
      this.tireLowpass.type = 'lowpass';
      this.tireLowpass.frequency.value = 3200;

      this.tireSquealGain = this.ctx.createGain();
      this.tireSquealGain.gain.value = 0;

      this.tireNoiseSrc = this.ctx.createBufferSource();
      this.tireNoiseSrc.buffer = this.noiseBuffer;
      this.tireNoiseSrc.loop = true;
      this.tireNoiseSrc.connect(this.tireBandpass);
      this.tireBandpass.connect(this.tireLowpass);
      this.tireLowpass.connect(this.tireSquealGain);
      this.tireSquealGain.connect(this.sfxGain);
      this.tireNoiseSrc.start();

      // Continuous Nitro Turbine chain (deep filtered pink noise + turbine whine + reinforced sub-bass)
      this.nosMasterGain = this.ctx.createGain();
      this.nosMasterGain.gain.value = 0;
      this.nosMasterGain.connect(this.sfxGain);

      this.nosFilter = this.ctx.createBiquadFilter();
      this.nosFilter.type = 'bandpass';
      this.nosFilter.frequency.value = 820;
      this.nosFilter.Q.value = 1.35;
      this.nosFilter.connect(this.nosMasterGain);

      this.nosNoiseSrc = this.ctx.createBufferSource();
      this.nosNoiseSrc.buffer = this.pinkNoiseBuffer;
      this.nosNoiseSrc.loop = true;
      this.nosNoiseSrc.connect(this.nosFilter);
      this.nosNoiseSrc.start();

      this.nosTurbineOsc = this.ctx.createOscillator();
      this.nosTurbineOsc.type = 'sawtooth';
      this.nosTurbineOsc.frequency.value = 250;
      this.nosTurbineFilter = this.ctx.createBiquadFilter();
      this.nosTurbineFilter.type = 'lowpass';
      this.nosTurbineFilter.frequency.value = 1450;
      this.nosTurbineGain = this.ctx.createGain();
      this.nosTurbineGain.gain.value = 0.14;
      this.nosTurbineOsc.connect(this.nosTurbineFilter);
      this.nosTurbineFilter.connect(this.nosTurbineGain);
      this.nosTurbineGain.connect(this.nosMasterGain);
      this.nosTurbineOsc.start();

      this.nosSubOsc = this.ctx.createOscillator();
      this.nosSubOsc.type = 'sine';
      this.nosSubOsc.frequency.value = 48;
      this.nosSubGain = this.ctx.createGain();
      this.nosSubGain.gain.value = 0.68;
      this.nosSubOsc.connect(this.nosSubGain);
      this.nosSubGain.connect(this.nosMasterGain);
      this.nosSubOsc.start();

      if (this.radioAudio) {
        this.ensureRadioAudioElement();
      }

      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public suspendContext(): void {
    if (!this.ctx) return;
    this.silenceContinuousEngineAndNos();
    if (this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  public resumeContext(): void {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setBgmMuted(muted: boolean): void {
    this.bgmMuted = muted;
    this.syncMusicBusLevels();
    this.notifyRadioListeners();
  }

  public setSfxMuted(muted: boolean): void {
    this.sfxMuted = muted;
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(muted ? 0 : 0.78, this.ctx.currentTime, 0.03);
    }
  }

  public setEngineMuted(muted: boolean): void {
    this.engineMuted = muted;
    if (this.engineMuteGain && this.ctx) {
      this.engineMuteGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.03);
    }
    this.notifyRadioListeners();
  }

  public setPausedMuffle(paused: boolean): void {
    this.isMusicMuffled = paused;
    this.syncMusicBusLevels();
  }

  // ==================== RADIO PLAYER (MP3 LOCAL + INDEXEDDB PERSISTENCE) ====================

  public getRadioState(): RadioStateSnapshot {
    const currentTrack =
      this.radioTracks.length > 0
        ? this.radioTracks[this.radioIndex % this.radioTracks.length]
        : null;
    const fallbackSynthTitle =
      !currentTrack && this.bgmMode === 'race'
        ? "APEX '96 // SYNTH RACE"
        : !currentTrack && this.bgmMode === 'title'
          ? "APEX '96 // NIGHT DRIVE"
          : null;
    const hasLocalTracks = this.radioTracks.some((track) => Boolean(track.isLocal));
    return {
      tracks: this.radioTracks,
      currentIndex: this.radioIndex,
      currentTitle: currentTrack ? currentTrack.title : fallbackSynthTitle,
      isPlaying: currentTrack ? this.radioIsPlaying : this.bgmMode !== null,
      hasTracks: this.radioTracks.length > 0,
      hasLocalTracks,
      bgmMuted: this.bgmMuted,
      engineMuted: this.engineMuted,
      trackChangeSeq: this.radioTrackChangeSeq,
    };
  }

  public subscribeRadioState(listener: (snapshot: RadioStateSnapshot) => void): () => void {
    this.radioListeners.add(listener);
    listener(this.getRadioState());
    return () => {
      this.radioListeners.delete(listener);
    };
  }

  private notifyRadioListeners(): void {
    if (this.radioListeners.size === 0) return;
    const snapshot = this.getRadioState();
    for (const listener of this.radioListeners) {
      listener(snapshot);
    }
  }

  private revokeLocalObjectUrls(): void {
    if (this.localObjectUrls.length === 0) return;
    for (const url of this.localObjectUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked URLs
      }
    }
    this.localObjectUrls = [];
  }

  private async hydratePersistedRadioTracks(): Promise<void> {
    const saved = await loadRadioTracksFromDb();
    if (this.disposed || this.hasUserLoadedTracksThisSession || saved.length === 0) {
      return;
    }

    this.revokeLocalObjectUrls();
    const restoredTracks: RadioTrack[] = [];
    for (const entry of saved) {
      const objectUrl = URL.createObjectURL(entry.blob);
      this.localObjectUrls.push(objectUrl);
      restoredTracks.push({
        title: cleanTrackTitle(entry.name),
        url: objectUrl,
        isLocal: true,
      });
    }

    this.radioTracks = restoredTracks;
    this.radioIndex = 0;
    this.radioConsecutiveErrors = 0;
    this.syncMusicBusLevels();
    this.notifyRadioListeners();

    // If audio is already unlocked and running (e.g. user tapped before IndexedDB finished), start seamlessly
    if (this.ctx && this.ctx.state === 'running' && (this.running || this.bgmMode !== null)) {
      this.startCurrentRadioTrack(this.running);
    }
  }

  private startCurrentRadioTrack(bumpToast: boolean): void {
    if (this.radioTracks.length === 0) return;
    this.unlock();
    const audioEl = this.ensureRadioAudioElement();
    if (!audioEl) return;

    const safeIndex =
      ((this.radioIndex % this.radioTracks.length) + this.radioTracks.length) %
      this.radioTracks.length;
    this.radioIndex = safeIndex;
    const track = this.radioTracks[safeIndex];

    // Silence synth BGM immediately while custom Radio Player is active
    this.stopBGM();
    this.syncMusicBusLevels();

    if (audioEl.src !== track.url) {
      audioEl.src = track.url;
    } else {
      audioEl.currentTime = 0;
    }

    if (bumpToast) {
      this.radioTrackChangeSeq += 1;
    }
    this.radioIsPlaying = true;
    this.notifyRadioListeners();

    const playPromise = audioEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        this.radioIsPlaying = false;
        this.notifyRadioListeners();
      });
    }
  }

  public loadLocalRadioFiles(files: FileList | File[]): void {
    const rawList = Array.from(files ?? []);
    const validFiles = rawList.filter((f) => isValidAudioFile(f));
    if (validFiles.length === 0) return;

    this.hasUserLoadedTracksThisSession = true;
    this.radioConsecutiveErrors = 0;

    // Revoke previous selection's ObjectURLs only when loading a new file selection
    this.revokeLocalObjectUrls();

    const nextTracks: RadioTrack[] = [];
    const recordsToPersist: PersistedRadioRecord[] = [];
    for (const file of validFiles) {
      const objectUrl = URL.createObjectURL(file);
      this.localObjectUrls.push(objectUrl);
      nextTracks.push({
        title: cleanTrackTitle(file.name),
        url: objectUrl,
        isLocal: true,
      });
      recordsToPersist.push({
        name: file.name,
        blob: file,
      });
    }

    this.radioTracks = nextTracks;
    this.radioIndex = 0;
    this.startCurrentRadioTrack(true);
    void saveRadioTracksToDb(recordsToPersist);
  }

  public clearSavedRadioTracks(): void {
    this.hasUserLoadedTracksThisSession = true;
    this.radioConsecutiveErrors = 0;
    if (this.radioAudio) {
      try {
        this.radioAudio.pause();
        this.radioAudio.removeAttribute('src');
        this.radioAudio.load();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.revokeLocalObjectUrls();
    this.radioTracks = this.getFallbackBundledTracks();
    this.radioIndex = 0;
    this.radioIsPlaying = false;
    void clearRadioTracksFromDb();

    this.syncMusicBusLevels();
    if (this.radioTracks.length > 0) {
      this.startCurrentRadioTrack(true);
      return;
    }

    if (this.running || this.isMusicMuffled) {
      this.startBgmLoop(false);
    }
    this.notifyRadioListeners();
  }

  public nextRadioTrack(): void {
    if (this.radioTracks.length === 0) return;
    this.radioConsecutiveErrors = 0;
    this.radioIndex = (this.radioIndex + 1) % this.radioTracks.length;
    this.startCurrentRadioTrack(true);
  }

  public prevRadioTrack(): void {
    if (this.radioTracks.length === 0) return;
    this.radioConsecutiveErrors = 0;
    this.radioIndex = (this.radioIndex - 1 + this.radioTracks.length) % this.radioTracks.length;
    this.startCurrentRadioTrack(true);
  }

  public dispose(): void {
    this.disposed = true;
    this.unbindFirstTouchUnlock();
    this.running = false;
    this.isMusicMuffled = false;
    this.silenceContinuousEngineAndNos();
    this.stopBGM();
    if (this.radioAudio) {
      try {
        this.radioAudio.pause();
        this.radioAudio.removeAttribute('src');
        this.radioAudio.load();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.revokeLocalObjectUrls();
    this.radioListeners.clear();
  }

  public setRaceContext(context: {
    sector?: number;
    wantedLevel?: number;
    policeActive?: boolean;
  }): void {
    if (typeof context.sector === 'number' && Number.isFinite(context.sector)) {
      this.raceSector = Math.max(1, Math.floor(context.sector));
    }
    if (typeof context.wantedLevel === 'number' && Number.isFinite(context.wantedLevel)) {
      this.raceWantedLevel = Math.max(1, Math.min(5, Math.floor(context.wantedLevel)));
    }
    if (typeof context.policeActive === 'boolean') {
      this.racePoliceActive = context.policeActive;
    }
  }

  public startTitleTheme(): void {
    this.unlock();
    this.setPausedMuffle(false);
    if (this.hasCustomRadioTracks()) {
      this.running = false;
      this.silenceContinuousEngineAndNos();
      this.stopBGM();
      if (!this.radioIsPlaying) {
        this.startCurrentRadioTrack(false);
      }
      return;
    }
    if (this.bgmMode === 'title' && this.titleTimerId !== null) return;
    this.running = false;
    this.silenceContinuousEngineAndNos();
    this.startTitleBgmLoop();
    this.notifyRadioListeners();
  }

  public stopTitleTheme(): void {
    if (this.bgmMode === 'title') {
      this.stopBGM();
    }
  }

  public startGameplayAudio(): void {
    this.unlock();
    this.setPausedMuffle(false);
    const shouldCrossfade = this.bgmMode === 'title' && this.titleTimerId !== null;
    this.running = true;
    if (this.hasCustomRadioTracks()) {
      this.stopBGM();
      if (this.radioAudio && this.radioAudio.src && !this.radioAudio.paused) {
        this.syncMusicBusLevels();
        this.notifyRadioListeners();
      } else {
        this.startCurrentRadioTrack(true);
      }
      return;
    }
    this.startBgmLoop(shouldCrossfade);
    this.radioTrackChangeSeq += 1;
    this.notifyRadioListeners();
  }

  public resumeGameplayAudio(): void {
    this.unlock();
    this.running = true;
    this.setPausedMuffle(false);
    if (this.hasCustomRadioTracks()) {
      const audioEl = this.ensureRadioAudioElement();
      if (audioEl && audioEl.paused && audioEl.src) {
        audioEl.play().catch(() => {});
      } else if (!audioEl?.src) {
        this.startCurrentRadioTrack(true);
      }
      return;
    }
    if (this.bgmMode !== 'race' || this.raceTimerId === null) {
      this.startBgmLoop(false);
    }
  }

  public pauseGameplayAudio(muffleMusic = false): void {
    this.running = false;
    this.silenceContinuousEngineAndNos();
    if (muffleMusic) {
      // Keep music playing smoothly muffled through the 450 Hz low-pass filter
      this.setPausedMuffle(true);
      return;
    }
    this.setPausedMuffle(false);
    this.stopBGM();
  }

  private silenceContinuousEngineAndNos(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.engineGain) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.04);
    }
    if (this.engineTextureGain) {
      this.engineTextureGain.gain.setTargetAtTime(0, t, 0.04);
    }
    if (this.engineVtecGain) {
      this.engineVtecGain.gain.setTargetAtTime(0, t, 0.04);
    }
    if (this.turboWhineGain) {
      this.turboWhineGain.gain.setTargetAtTime(0, t, 0.04);
    }
    if (this.tireSquealGain) {
      this.tireSquealGain.gain.setTargetAtTime(0, t, 0.04);
    }
    if (this.nosMasterGain) {
      this.nosMasterGain.gain.setTargetAtTime(0, t, 0.04);
    }
    this.nosActiveSinceMs = 0;
    this.turboBoostLevel = 0;
  }

  private clearTitleFadeTimer(): void {
    if (this.titleFadeTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.titleFadeTimerId);
      this.titleFadeTimerId = null;
    }
  }

  private stopTitleSourcesOnly(): void {
    this.clearTitleFadeTimer();
    if (this.titleTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.titleTimerId);
      this.titleTimerId = null;
    }
    for (const node of this.activeTitleSources) {
      try {
        node.onended = null;
        node.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }
    this.activeTitleSources.clear();
  }

  private stopRaceSourcesOnly(): void {
    if (this.raceTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.raceTimerId);
      this.raceTimerId = null;
    }
    for (const node of this.activeRaceSources) {
      try {
        node.onended = null;
        node.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }
    this.activeRaceSources.clear();
  }

  public stopBGM(): void {
    this.bgmMode = null;
    this.stopTitleSourcesOnly();
    this.stopRaceSourcesOnly();
  }

  private trackTitleSource(node: AudioScheduledSourceNode): void {
    this.activeTitleSources.add(node);
    node.onended = () => {
      this.activeTitleSources.delete(node);
    };
  }

  private trackRaceSource(node: AudioScheduledSourceNode): void {
    this.activeRaceSources.add(node);
    node.onended = () => {
      this.activeRaceSources.delete(node);
    };
  }

  // ==================== UI ARCADE SOUND EFFECTS ====================

  private playMetallicClick(baseHz: number, peakGain = 0.12): void {
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime;

    // Inharmonic FM ping for authentic 16-bit metallic arcade UI click
    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const hp = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(baseHz, t);
    carrier.frequency.exponentialRampToValueAtTime(baseHz * 1.48, t + 0.022);

    mod.type = 'sine';
    mod.frequency.setValueAtTime(baseHz * 2.83, t);
    modGain.gain.setValueAtTime(baseHz * 1.4, t);
    modGain.gain.exponentialRampToValueAtTime(8, t + 0.024);

    hp.type = 'highpass';
    hp.frequency.value = 620;

    env.gain.setValueAtTime(0.004, t);
    env.gain.linearRampToValueAtTime(peakGain, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.042);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(hp);
    hp.connect(env);
    env.connect(this.sfxGain);
    carrier.start(t);
    mod.start(t);
    carrier.stop(t + 0.048);
    mod.stop(t + 0.048);

    // Crisp mechanical micro-switch transient
    if (this.noiseBuffer) {
      const snap = this.ctx.createBufferSource();
      snap.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3400;
      bp.Q.value = 2.6;
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(peakGain * 0.45, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.016);
      snap.connect(bp);
      bp.connect(sg);
      sg.connect(this.sfxGain);
      snap.start(t);
      snap.stop(t + 0.02);
    }
  }

  public playUiToggle(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    this.playMetallicClick(1180, 0.12);
  }

  public playUiStart(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    this.playMetallicClick(1320, 0.11);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playFmBellNote(freq, t + idx * 0.038, 0.16, 0.14);
    });
  }

  public playCarSelect(carId: CarId): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const prof = getCarIgnitionProfile(carId);

    // 1. Crisp metallic 16-bit garage latch click
    this.playMetallicClick(prof.clickHz * 1.18, 0.13);

    // 2. Brief characteristic model ignition rev
    const revStart = t + 0.035;
    const revOsc = this.ctx.createOscillator();
    const revSub = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const rg = this.ctx.createGain();

    revOsc.type = prof.wave;
    revOsc.frequency.setValueAtTime(prof.startHz, revStart);
    revOsc.frequency.exponentialRampToValueAtTime(prof.peakHz, revStart + 0.11);
    revOsc.frequency.exponentialRampToValueAtTime(prof.startHz * 1.12, revStart + 0.25);

    revSub.type = 'sine';
    revSub.frequency.setValueAtTime(prof.startHz * 0.5, revStart);
    revSub.frequency.exponentialRampToValueAtTime(prof.peakHz * 0.5, revStart + 0.11);

    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(280, revStart);
    lp.frequency.exponentialRampToValueAtTime(620, revStart + 0.1);
    lp.frequency.exponentialRampToValueAtTime(220, revStart + 0.25);

    rg.gain.setValueAtTime(0.005, revStart);
    rg.gain.linearRampToValueAtTime(0.18, revStart + 0.035);
    rg.gain.exponentialRampToValueAtTime(0.001, revStart + 0.26);

    revOsc.connect(lp);
    revSub.connect(lp);
    lp.connect(rg);
    rg.connect(this.sfxGain);
    revOsc.start(revStart);
    revSub.start(revStart);
    revOsc.stop(revStart + 0.27);
    revSub.stop(revStart + 0.27);
  }

  // ==================== MODULAR PROCEDURAL ENGINE + CONTINUOUS SFX ====================

  public updateEngine(
    rpm: number,
    speedKmh: number,
    isCrashed: boolean,
    lowFuel: boolean,
    nowMs: number,
    gear: 'LO' | 'HI' = 'LO',
    nosActive = false,
    driftIntensity = 0,
    throttleActive = true
  ): void {
    if (
      !this.initialized ||
      !this.ctx ||
      !this.engineOscA ||
      !this.engineOscB ||
      !this.engineOscVtec ||
      !this.engineSubOsc ||
      !this.engineOscBGain ||
      !this.engineVtecFilter ||
      !this.engineVtecGain ||
      !this.engineSubGain ||
      !this.engineFilter ||
      !this.engineGain
    ) {
      return;
    }

    const t = this.ctx.currentTime;
    if (!this.running || isCrashed) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.05);
      if (this.engineTextureGain) {
        this.engineTextureGain.gain.setTargetAtTime(0, t, 0.05);
      }
      this.engineVtecGain.gain.setTargetAtTime(0, t, 0.05);
      if (this.turboWhineGain) {
        this.turboWhineGain.gain.setTargetAtTime(0, t, 0.05);
      }
      if (this.tireSquealGain) {
        this.tireSquealGain.gain.setTargetAtTime(0, t, 0.05);
      }
      if (this.nosMasterGain) {
        this.nosMasterGain.gain.setTargetAtTime(0, t, 0.05);
      }
      this.nosActiveSinceMs = 0;
      this.turboBoostLevel = 0;
      this.smoothedThrottleLoad = 0;
      this.prevThrottleActive = throttleActive;
      return;
    }

    const clampedRpm = rpm < 0 ? 0 : rpm > 1.15 ? 1.15 : rpm;
    const speedNorm = speedKmh < 0 ? 0 : speedKmh > 465 ? 1 : speedKmh / 465;
    const isHiGear = gear === 'HI';
    const isOnGas = throttleActive || nosActive;

    // Smooth throttle load response: quick bite on acceleration, natural vacuum drop on decel
    const targetLoad = isOnGas ? 1.0 : 0.0;
    this.smoothedThrottleLoad += (targetLoad - this.smoothedThrottleLoad) * (isOnGas ? 0.22 : 0.13);
    const load = this.smoothedThrottleLoad;

    // Off-throttle overrun deceleration burble (zero allocations: pure trig modulation)
    const decelActive = !isOnGas && speedKmh > 55 && clampedRpm > 0.26;
    let decelBurble = 0;
    if (decelActive) {
      const waveA = Math.sin(nowMs * 0.052);
      const waveB = Math.sin(nowMs * 0.031 + 1.3);
      const rawPulse = waveA * waveB;
      decelBurble = rawPulse > 0.2 ? (rawPulse - 0.2) * 1.25 : 0;

      // Subtle dry overrun pop on initial lift-off from high RPM
      if (this.prevThrottleActive && clampedRpm > 0.66 && nowMs - this.lastOverrunPopMs > 680) {
        this.lastOverrunPopMs = nowMs;
        this.playExhaustBackfirePop(t, 0.16);
      }
    }

    const loadVolumeScale = 0.62 + load * 0.44;
    const loadFilterScale = 0.5 + load * 0.58;
    const loadHarmonicScale = 0.45 + load * 0.62;

    let baseFreq = 0;
    let oscBMul = 2.0;
    let vtecFreq = 0;
    let vtecFilterHz = 1200;
    let vtecGainTarget = 0;
    let filterCutoff = 220;
    let bodyEqHz = 250;
    let oscBGainTarget = 0.34;
    let subGainTarget = 0.38;
    let textureHz = 360;
    let textureGainTarget = 0.08;
    let engineGainTarget = 0.085;

    if (this.engineProfile === 'vtec_na') {
      // Civic Type R '98 B16B: bloco encorpado + ronco médio cheio + crossover VTEC metálico acima de ~68% RPM
      const gearBase = isHiGear ? 50 : 40;
      const rpmSpan = isHiGear ? 74 : 62;
      baseFreq = gearBase + clampedRpm * rpmSpan + speedNorm * 16 + (nosActive ? 10 : 0);

      const vtecStage = clampedRpm > 0.66 ? Math.min(1, (clampedRpm - 0.66) / 0.16) : 0;
      oscBMul = 2.0;
      vtecFreq = baseFreq * (3.0 + vtecStage * 0.04);
      vtecFilterHz = 920 + vtecStage * 1160 + clampedRpm * 240 + load * 260;
      vtecGainTarget = (0.025 * load + vtecStage * (0.14 + clampedRpm * 0.08)) * loadHarmonicScale;

      bodyEqHz = 215 + clampedRpm * 135;
      oscBGainTarget = (0.32 + clampedRpm * 0.18 + vtecStage * 0.14 + (nosActive ? 0.1 : 0)) * loadHarmonicScale;
      subGainTarget = (nosActive ? 0.56 : 0.42 - vtecStage * 0.07) * (0.78 + load * 0.26);
      textureHz = 310 + clampedRpm * 460 + vtecStage * 380;
      textureGainTarget = 0.055 + load * (0.095 + clampedRpm * 0.06) + decelBurble * 0.12;
      filterCutoff =
        (165 + clampedRpm * (isHiGear ? 290 : 235) + vtecStage * 310 + (nosActive ? 120 : 0)) *
          loadFilterScale +
        decelBurble * 95;
      engineGainTarget =
        (0.084 + clampedRpm * 0.05 + vtecStage * 0.024 + (nosActive ? 0.025 : 0)) * loadVolumeScale;
    } else if (this.engineProfile === 'turbo_4cyl') {
      // 4-cyl Turbocharged: mid-low punch + spool whine + BOV hiss on throttle lift
      const gearBase = isHiGear ? 42 : 34;
      baseFreq = gearBase + clampedRpm * (isHiGear ? 56 : 46) + speedNorm * 14 + (nosActive ? 9 : 0);
      oscBMul = nosActive ? 2.0 : 1.5;
      vtecFreq = baseFreq * 2.5;
      vtecFilterHz = 820 + clampedRpm * 620 + load * 220;
      vtecGainTarget = clampedRpm * 0.065 * loadHarmonicScale;
      bodyEqHz = 195 + clampedRpm * 115;
      oscBGainTarget = (0.32 + clampedRpm * 0.2 + (nosActive ? 0.12 : 0)) * loadHarmonicScale;
      subGainTarget = (nosActive ? 0.58 : 0.46) * (0.8 + load * 0.25);
      textureHz = 280 + clampedRpm * 420;
      textureGainTarget = 0.06 + load * (0.1 + clampedRpm * 0.05) + decelBurble * 0.14;
      filterCutoff =
        (148 + clampedRpm * (isHiGear ? 245 : 195) + (nosActive ? 115 : 0)) * loadFilterScale +
        decelBurble * 105;
      engineGainTarget = (0.082 + clampedRpm * 0.048 + (nosActive ? 0.026 : 0)) * loadVolumeScale;
    } else if (this.engineProfile === 'inline6_gt') {
      // Inline-6 GT: creamy balanced 1.0x / 1.5x / 3.0x harmonic stack
      const gearBase = isHiGear ? 46 : 36;
      baseFreq = gearBase + clampedRpm * (isHiGear ? 64 : 52) + speedNorm * 15 + (nosActive ? 9 : 0);
      oscBMul = 1.5;
      vtecFreq = baseFreq * 3.0;
      vtecFilterHz = 1040 + clampedRpm * 820 + load * 240;
      vtecGainTarget = (0.045 + clampedRpm * 0.095) * loadHarmonicScale;
      bodyEqHz = 230 + clampedRpm * 140;
      oscBGainTarget = (0.38 + clampedRpm * 0.16) * loadHarmonicScale;
      subGainTarget = (nosActive ? 0.52 : 0.38) * (0.78 + load * 0.25);
      textureHz = 340 + clampedRpm * 510;
      textureGainTarget = 0.05 + load * (0.085 + clampedRpm * 0.05) + decelBurble * 0.11;
      filterCutoff =
        (175 + clampedRpm * (isHiGear ? 290 : 230) + (nosActive ? 110 : 0)) * loadFilterScale +
        decelBurble * 90;
      engineGainTarget = (0.082 + clampedRpm * 0.046 + (nosActive ? 0.024 : 0)) * loadVolumeScale;
    } else {
      // Rotary Wankel: high-revving metallic scream with sharp overrun burble
      const gearBase = isHiGear ? 64 : 52;
      baseFreq = gearBase + clampedRpm * (isHiGear ? 96 : 80) + speedNorm * 20 + (nosActive ? 14 : 0);
      oscBMul = 2.0;
      vtecFreq = baseFreq * 3.5;
      vtecFilterHz = 1320 + clampedRpm * 1220 + load * 280;
      vtecGainTarget = (0.08 + clampedRpm * 0.15) * loadHarmonicScale;
      bodyEqHz = 280 + clampedRpm * 180;
      oscBGainTarget = (0.42 + clampedRpm * 0.18) * loadHarmonicScale;
      subGainTarget = (nosActive ? 0.42 : 0.24) * (0.78 + load * 0.25);
      textureHz = 420 + clampedRpm * 640;
      textureGainTarget = 0.055 + load * (0.09 + clampedRpm * 0.06) + decelBurble * 0.15;
      filterCutoff =
        (230 + clampedRpm * (isHiGear ? 390 : 320) + (nosActive ? 145 : 0)) * loadFilterScale +
        decelBurble * 115;
      engineGainTarget = (0.078 + clampedRpm * 0.048 + (nosActive ? 0.022 : 0)) * loadVolumeScale;
    }

    this.engineOscA.frequency.setTargetAtTime(baseFreq, t, 0.032);
    this.engineOscB.frequency.setTargetAtTime(baseFreq * oscBMul, t, 0.032);
    this.engineOscVtec.frequency.setTargetAtTime(vtecFreq, t, 0.032);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.042);

    this.engineOscBGain.gain.setTargetAtTime(oscBGainTarget, t, 0.04);
    this.engineVtecFilter.frequency.setTargetAtTime(vtecFilterHz, t, 0.04);
    this.engineVtecGain.gain.setTargetAtTime(vtecGainTarget, t, 0.04);
    this.engineSubGain.gain.setTargetAtTime(subGainTarget, t, 0.045);
    if (this.engineSubFilter) {
      this.engineSubFilter.frequency.setTargetAtTime(115 + clampedRpm * 70 + load * 35, t, 0.045);
    }
    if (this.engineBodyEq) {
      this.engineBodyEq.frequency.setTargetAtTime(bodyEqHz, t, 0.045);
    }
    if (this.engineTextureFilter && this.engineTextureGain) {
      this.engineTextureFilter.frequency.setTargetAtTime(textureHz, t, 0.04);
      this.engineTextureGain.gain.setTargetAtTime(textureGainTarget, t, 0.04);
    }
    this.engineFilter.frequency.setTargetAtTime(filterCutoff, t, 0.04);
    this.engineGain.gain.setTargetAtTime(engineGainTarget, t, 0.04);

    // Turbo spool whine + lift-off blow-off valve (only on 'turbo_4cyl')
    if (this.turboWhineOsc && this.turboWhineFilter && this.turboWhineGain) {
      if (this.engineProfile === 'turbo_4cyl') {
        const targetBoost = throttleActive && clampedRpm > 0.42 ? Math.min(1, (clampedRpm - 0.42) / 0.55) : 0;
        if (!throttleActive && this.prevThrottleActive && this.turboBoostLevel > 0.52 && nowMs - this.lastBovMs > 380) {
          this.lastBovMs = nowMs;
          this.playTurboBlowOff(0.75 + this.turboBoostLevel * 0.35, 0, 2350);
        }
        this.turboBoostLevel += (targetBoost - this.turboBoostLevel) * 0.12;
        const spoolHz = 1480 + this.turboBoostLevel * 1850 + (nosActive ? 380 : 0);
        this.turboWhineOsc.frequency.setTargetAtTime(spoolHz, t, 0.05);
        this.turboWhineFilter.frequency.setTargetAtTime(spoolHz, t, 0.05);
        this.turboWhineGain.gain.setTargetAtTime(this.turboBoostLevel * 0.055, t, 0.05);
      } else {
        this.turboBoostLevel = 0;
        this.turboWhineGain.gain.setTargetAtTime(0, t, 0.05);
      }
    }
    this.prevThrottleActive = throttleActive;

    // Continuous Drift Tire Squeal (proportional to driftIntensity, zero allocations)
    if (this.tireBandpass && this.tireSquealGain) {
      const squealNorm =
        driftIntensity > 0.1 && speedKmh > 38
          ? Math.min(1, (driftIntensity - 0.1) / 0.72) * Math.min(1, (speedKmh - 38) / 95)
          : 0;
      if (squealNorm > 0.01) {
        const squealHz = 1280 + squealNorm * 540 + speedNorm * 240;
        this.tireBandpass.frequency.setTargetAtTime(squealHz, t, 0.04);
        this.tireSquealGain.gain.setTargetAtTime(squealNorm * 0.165, t, 0.04);
      } else {
        this.tireSquealGain.gain.setTargetAtTime(0, t, 0.055);
      }
    }

    // Continuous Deep Nitro Propulsion / Turbine Blow
    if (this.nosMasterGain && this.nosFilter && this.nosTurbineOsc && this.nosSubOsc) {
      if (nosActive) {
        if (this.nosActiveSinceMs <= 0) {
          this.nosActiveSinceMs = nowMs;
        }
        const elapsedSec = Math.max(0, (nowMs - this.nosActiveSinceMs) / 1000);
        const sweepT = Math.min(1, elapsedSec / 1.4);
        const targetCutoff = 680 + sweepT * 1380 + speedNorm * 420;
        const turbineHz = 240 + sweepT * 240 + clampedRpm * 90;
        const subHz = 46 + speedNorm * 18;

        this.nosFilter.frequency.setTargetAtTime(targetCutoff, t, 0.06);
        this.nosTurbineOsc.frequency.setTargetAtTime(turbineHz, t, 0.06);
        this.nosSubOsc.frequency.setTargetAtTime(subHz, t, 0.06);
        this.nosMasterGain.gain.setTargetAtTime(0.28, t, 0.05);
      } else {
        this.nosActiveSinceMs = 0;
        this.nosMasterGain.gain.setTargetAtTime(0, t, 0.055);
      }
    }

    if (lowFuel && nowMs - this.lastLowFuelPulse >= 2500) {
      this.lastLowFuelPulse = nowMs;
      this.playLowFuelAlarm();
    }
  }

  private playTurboBlowOff(intensity = 1, startDelaySec = 0, peakStartHz = 1950): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime + startDelaySec;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(peakStartHz, t);
    bp.frequency.exponentialRampToValueAtTime(560, t + 0.16 * intensity);
    bp.Q.value = 2.6;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(2600, peakStartHz + 650);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.22 * intensity, t + 0.018);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18 * intensity);

    src.connect(bp);
    bp.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.2 * intensity);
  }

  private playExhaustBackfirePop(startTime: number, gainPeak: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;

    // Short filtered low-end dry exhaust cut (85ms crisp pop)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(560, startTime);
    lp.frequency.exponentialRampToValueAtTime(115, startTime + 0.082);
    lp.Q.value = 2.3;

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(gainPeak, startTime);
    ng.gain.exponentialRampToValueAtTime(0.001, startTime + 0.085);

    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(startTime);
    src.stop(startTime + 0.09);

    const punch = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(158, startTime);
    punch.frequency.exponentialRampToValueAtTime(48, startTime + 0.08);
    pg.gain.setValueAtTime(gainPeak * 0.8, startTime);
    pg.gain.exponentialRampToValueAtTime(0.001, startTime + 0.085);
    punch.connect(pg);
    pg.connect(this.sfxGain);
    punch.start(startTime);
    punch.stop(startTime + 0.09);
  }

  public playShift(toGear: 'LO' | 'HI', rpm = 1.0): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(toGear === 'HI' ? 148 : 192, t);
    osc.frequency.exponentialRampToValueAtTime(toGear === 'HI' ? 66 : 94, t + 0.08);
    g.gain.setValueAtTime(0.19, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.095);

    const isHighRpmPop = shouldTriggerExhaustPop(toGear, rpm) || rpm >= 0.78;
    if (isHighRpmPop) {
      // Dry exhaust backfire pop on high-RPM gear shift
      this.playExhaustBackfirePop(t, 0.36);
      this.playExhaustBackfirePop(t + 0.082, 0.27);
      if (this.engineProfile === 'turbo_4cyl') {
        this.playTurboBlowOff(1.15, 0.14, 2850);
      }
    } else if (this.engineProfile === 'turbo_4cyl') {
      this.playTurboBlowOff(toGear === 'HI' ? 0.95 : 0.62);
    } else {
      // Crisp dry single exhaust snap for naturally aspirated / rotary shifts
      this.playExhaustBackfirePop(t, 0.2);
    }
  }

  public playSkid(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(920, t);
    bp.frequency.linearRampToValueAtTime(540, t + 0.3);
    bp.Q.value = 2.8;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1650;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.02, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);

    src.connect(bp);
    bp.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.34);
  }

  public playSpark(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 1.8;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.085);
  }

  public playCarImpact(heavy = false, intensity = 1): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const scale = Math.max(0.65, Math.min(1.6, intensity));

    // Filtered metallic snap / crunch burst scaled proportionally to impact force
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((heavy ? 760 : 980) * (0.9 + scale * 0.15), t);
    bp.frequency.exponentialRampToValueAtTime(190, t + (heavy ? 0.21 : 0.11));
    bp.Q.value = heavy ? 1.8 : 1.5;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime((heavy ? 0.3 : 0.18) * scale, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.22 : 0.12));

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + (heavy ? 0.24 : 0.13));

    // Heavy sub-bass punch (85Hz -> 32Hz) for Burnout/FlatOut visceral weight
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = heavy ? 'sine' : 'triangle';
    sub.frequency.setValueAtTime(heavy ? 85 : 115, t);
    sub.frequency.exponentialRampToValueAtTime(32, t + (heavy ? 0.19 : 0.1));
    sg.gain.setValueAtTime((heavy ? 0.42 : 0.22) * scale, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.21 : 0.11));
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + (heavy ? 0.22 : 0.12));
  }

  public playHeavyImpact(intensity = 1.15): void {
    this.playCarImpact(true, intensity);
  }

  public playDoorGrind(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    // Resonant metallic chassis-on-chassis scrape noise
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(740, t);
    bp.frequency.linearRampToValueAtTime(1280, t + 0.045);
    bp.frequency.linearRampToValueAtTime(620, t + 0.1);
    bp.Q.value = 3.2;

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.01, t);
    ng.gain.linearRampToValueAtTime(0.18, t + 0.014);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.105);

    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.11);

    // Gritty low sheet-metal vibration
    const grit = this.ctx.createOscillator();
    const gg = this.ctx.createGain();
    grit.type = 'sawtooth';
    grit.frequency.setValueAtTime(92, t);
    grit.frequency.linearRampToValueAtTime(118, t + 0.09);
    gg.gain.setValueAtTime(0.08, t);
    gg.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    grit.connect(gg);
    gg.connect(this.sfxGain);
    grit.start(t);
    grit.stop(t + 0.105);
  }

  public playConeToss(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(115, t + 0.08);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.095);
  }

  public playLowFuelAlarm(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(165, t + 0.16);

    lp.type = 'lowpass';
    lp.frequency.value = 480;

    g.gain.setValueAtTime(0.005, t);
    g.gain.linearRampToValueAtTime(0.1, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    osc.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  private playFmBellNote(freq: number, startTime: number, duration: number, peakGain: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const env = this.ctx.createGain();

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, startTime);

    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2, startTime);
    modGain.gain.setValueAtTime(freq * 0.55, startTime);
    modGain.gain.exponentialRampToValueAtTime(1, startTime + duration * 0.45);

    env.gain.setValueAtTime(0.002, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.01);
    env.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(env);
    env.connect(this.sfxGain);

    carrier.start(startTime);
    mod.start(startTime);
    carrier.stop(startTime + duration + 0.02);
    mod.stop(startTime + duration + 0.02);
  }

  public playFuelPickup(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const chord = [440.0, 554.37, 659.25, 880.0];
    chord.forEach((freq, idx) => {
      this.playFmBellNote(freq, t + idx * 0.05, 0.22, 0.16);
    });
  }

  public playRecoveryChime(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    this.playFmBellNote(392.0, t, 0.16, 0.13);
    this.playFmBellNote(587.33, t + 0.055, 0.2, 0.14);
  }

  public playRepairPickup(isSuper = false): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const notes = isSuper
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
      : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playFmBellNote(freq, t + idx * 0.042, isSuper ? 0.24 : 0.18, isSuper ? 0.17 : 0.15);
    });
  }

  public playExplosion(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, t);
    lp.frequency.exponentialRampToValueAtTime(65, t + 0.42);

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.45, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.46);

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 0.34);
    sg.gain.setValueAtTime(0.44, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + 0.4);
  }

  public playJetWhoosh(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(280, t);
    bp.frequency.exponentialRampToValueAtTime(1450, t + 0.25);
    bp.frequency.exponentialRampToValueAtTime(240, t + 0.72);
    bp.Q.value = 1.9;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.02, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.75);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.78);

    // Scheduled precisely on hardware AudioContext clock
    const chord = [440.0, 554.37, 659.25, 880.0];
    chord.forEach((freq, idx) => {
      this.playFmBellNote(freq, t + 0.18 + idx * 0.05, 0.22, 0.16);
    });
  }

  public playNitroBoost(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    this.playTurboBlowOff(1.25, 0, 2250);

    const sub = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const sg = this.ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(64, t);
    sub.frequency.exponentialRampToValueAtTime(132, t + 0.26);

    lp.type = 'lowpass';
    lp.frequency.value = 340;

    sg.gain.setValueAtTime(0.02, t);
    sg.gain.linearRampToValueAtTime(0.24, t + 0.04);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.36);

    sub.connect(lp);
    lp.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + 0.38);
  }

  public playNearMiss(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    // Short high-speed air-whoosh impact (~150ms filtered noise sweep + subtle air thump)
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2150, t);
      bp.frequency.exponentialRampToValueAtTime(420, t + 0.15);
      bp.Q.value = 1.6;

      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.01, t);
      wg.gain.linearRampToValueAtTime(0.28, t + 0.025);
      wg.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

      src.connect(bp);
      bp.connect(wg);
      wg.connect(this.sfxGain);
      src.start(t);
      src.stop(t + 0.17);
    }

    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(145, t);
    thump.frequency.exponentialRampToValueAtTime(52, t + 0.09);
    tg.gain.setValueAtTime(0.16, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    thump.connect(tg);
    tg.connect(this.sfxGain);
    thump.start(t);
    thump.stop(t + 0.11);

    this.playFmBellNote(587.33, t, 0.14, 0.13);
    this.playFmBellNote(783.99, t + 0.045, 0.18, 0.14);
  }

  public playNemesisHorn(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    for (const offset of [0, 0.24]) {
      const s = t + offset;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 430;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, s);
      g.gain.linearRampToValueAtTime(0.24, s + 0.025);
      g.gain.setValueAtTime(0.22, s + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, s + 0.21);

      for (const freq of [110.0, 138.59]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, s);
        osc.connect(lp);
        osc.start(s);
        osc.stop(s + 0.22);
      }

      lp.connect(g);
      g.connect(this.sfxGain);
    }
  }

  public playNemesisTelegraphGrowl(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(210, t);
    lp.frequency.linearRampToValueAtTime(390, t + 0.36);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.08);
    g.gain.setValueAtTime(0.22, t + 0.32);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.44);

    for (const [startHz, endHz] of [
      [58, 92],
      [87, 138],
    ]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(startHz, t);
      osc.frequency.exponentialRampToValueAtTime(endHz, t + 0.4);
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + 0.45);
    }

    lp.connect(g);
    g.connect(this.sfxGain);
  }

  public playPoliceSiren(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(440, t);
    osc.frequency.linearRampToValueAtTime(620, t + 0.15);
    osc.frequency.linearRampToValueAtTime(440, t + 0.3);
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.34);
  }

  public playRivalHit(intensity = 1): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const scale = Math.max(0.75, Math.min(1.6, intensity));

    // Sub-bass 85Hz -> 32Hz Takedown body slam
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(85, t);
    sub.frequency.exponentialRampToValueAtTime(32, t + 0.2);
    sg.gain.setValueAtTime(0.42 * scale, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + 0.23);

    // Sawtooth crunch harmonic
    const punch = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const pg = this.ctx.createGain();
    punch.type = 'sawtooth';
    punch.frequency.setValueAtTime(155, t);
    punch.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 0.16);
    pg.gain.setValueAtTime(0.26 * scale, t);
    pg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    punch.connect(lp);
    lp.connect(pg);
    pg.connect(this.sfxGain);
    punch.start(t);
    punch.stop(t + 0.19);

    // Metallic crunch snap
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1020, t);
      bp.frequency.exponentialRampToValueAtTime(340, t + 0.15);
      bp.Q.value = 1.8;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.28 * scale, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      src.start(t);
      src.stop(t + 0.17);
    }

    this.playSpark();
  }

  public playWantedUp(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    [329.63, 440.0, 587.33].forEach((freq, i) => {
      this.playFmBellNote(freq, t + i * 0.08, 0.18, 0.14);
    });
  }

  public playCatMeow(variant: 'enter' | 'taunt' | 'happy' = 'enter'): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    const dur = variant === 'taunt' ? 0.34 : variant === 'happy' ? 0.2 : 0.24;
    const carrier = this.ctx.createOscillator();
    const harmonic = this.ctx.createOscillator();
    const formant = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    carrier.type = 'sawtooth';
    harmonic.type = 'triangle';

    // Formant bandpass filter ("m-e-o-w" vowel sweep)
    formant.type = 'bandpass';
    formant.Q.setValueAtTime(3.2, t);

    if (variant === 'enter') {
      // Short curious "mrr-ow?" when Cadu trots into the outer lane
      carrier.frequency.setValueAtTime(490, t);
      carrier.frequency.exponentialRampToValueAtTime(830, t + 0.09);
      carrier.frequency.exponentialRampToValueAtTime(590, t + dur);

      harmonic.frequency.setValueAtTime(980, t);
      harmonic.frequency.exponentialRampToValueAtTime(1660, t + 0.09);
      harmonic.frequency.exponentialRampToValueAtTime(1180, t + dur);

      formant.frequency.setValueAtTime(720, t);
      formant.frequency.exponentialRampToValueAtTime(1550, t + 0.1);
      formant.frequency.exponentialRampToValueAtTime(680, t + dur);
    } else if (variant === 'taunt') {
      // Cheeky high-pitched mocking meow when player tries to hit Cadu and takes Karma
      carrier.frequency.setValueAtTime(620, t);
      carrier.frequency.exponentialRampToValueAtTime(1140, t + 0.08);
      carrier.frequency.exponentialRampToValueAtTime(760, t + 0.17);
      carrier.frequency.exponentialRampToValueAtTime(1040, t + 0.24);
      carrier.frequency.exponentialRampToValueAtTime(520, t + dur);

      harmonic.frequency.setValueAtTime(1240, t);
      harmonic.frequency.exponentialRampToValueAtTime(2280, t + 0.08);
      harmonic.frequency.exponentialRampToValueAtTime(1520, t + 0.17);
      harmonic.frequency.exponentialRampToValueAtTime(2080, t + 0.24);
      harmonic.frequency.exponentialRampToValueAtTime(1040, t + dur);

      formant.frequency.setValueAtTime(850, t);
      formant.frequency.exponentialRampToValueAtTime(1920, t + 0.09);
      formant.frequency.exponentialRampToValueAtTime(1100, t + 0.18);
      formant.frequency.exponentialRampToValueAtTime(1750, t + 0.25);
      formant.frequency.exponentialRampToValueAtTime(640, t + dur);
    } else {
      // Short happy chirp-meow on clean Respect dodge
      carrier.frequency.setValueAtTime(560, t);
      carrier.frequency.exponentialRampToValueAtTime(960, t + 0.08);
      carrier.frequency.exponentialRampToValueAtTime(840, t + dur);

      harmonic.frequency.setValueAtTime(1120, t);
      harmonic.frequency.exponentialRampToValueAtTime(1920, t + 0.08);
      harmonic.frequency.exponentialRampToValueAtTime(1680, t + dur);

      formant.frequency.setValueAtTime(820, t);
      formant.frequency.exponentialRampToValueAtTime(1680, t + 0.09);
      formant.frequency.exponentialRampToValueAtTime(1180, t + dur);
    }

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(variant === 'taunt' ? 0.22 : 0.18, t + 0.025);
    gain.gain.setValueAtTime(variant === 'taunt' ? 0.2 : 0.16, t + dur * 0.65);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    carrier.connect(formant);
    harmonic.connect(formant);
    formant.connect(gain);
    gain.connect(this.sfxGain);

    carrier.start(t);
    harmonic.start(t);
    carrier.stop(t + dur + 0.02);
    harmonic.stop(t + dur + 0.02);
  }

  public playVictoryFanfare(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const melody = [
      { f: 440.0, d: 0.16, at: 0 },
      { f: 440.0, d: 0.16, at: 0.14 },
      { f: 440.0, d: 0.16, at: 0.28 },
      { f: 554.37, d: 0.28, at: 0.42 },
      { f: 493.88, d: 0.18, at: 0.66 },
      { f: 554.37, d: 0.18, at: 0.82 },
      { f: 659.25, d: 0.55, at: 0.98 },
    ];
    melody.forEach((n) => {
      this.playFmBellNote(n.f, t + n.at, n.d, 0.18);
    });
  }

  public playUnlockFanfare(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const notes = [
      { f: 523.25, at: 0, d: 0.14 },
      { f: 659.25, at: 0.08, d: 0.14 },
      { f: 783.99, at: 0.16, d: 0.16 },
      { f: 1046.5, at: 0.25, d: 0.22 },
      { f: 1318.51, at: 0.36, d: 0.42 },
    ];
    notes.forEach((n) => {
      this.playFmBellNote(n.f, t + n.at, n.d, 0.17);
    });
  }

  public playLightningThunder(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(680, t);
    lp.frequency.exponentialRampToValueAtTime(75, t + 0.65);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.02, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.7);
  }

  public playStaticGlitch(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, t);
    bp.frequency.linearRampToValueAtTime(980, t + 0.24);
    bp.Q.value = 3.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.28);
  }

  public playJumpRampWhoosh(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.16);
    osc.frequency.exponentialRampToValueAtTime(260, t + 0.34);
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.38);
  }

  public playCheckpointChime(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    this.playFmBellNote(783.99, t, 0.14, 0.16);
    this.playFmBellNote(1046.5, t + 0.08, 0.24, 0.19);
  }

  public playStuntFlipFanfare(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    this.playFmBellNote(587.33, t, 0.1, 0.15);
    this.playFmBellNote(880.0, t + 0.06, 0.12, 0.17);
    this.playFmBellNote(1174.66, t + 0.13, 0.28, 0.2);
  }

  public playEmpWarningBeep(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1180, t);
    osc.frequency.exponentialRampToValueAtTime(860, t + 0.09);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.11);
  }

  public playEmpDischarge(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    this.playStaticGlitch();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.42);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.46);
  }

  public playTirePuncture(): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1800, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.36);
  }

  public playTankerShockwave(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    this.playExplosion();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.55);
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  public playRoadsideSmash(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    this.playConeToss();
  }

  public playJammerPulse(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    // 1. Sub-bass electromagnetic thump (190 Hz -> 42 Hz)
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(190, t);
    sub.frequency.exponentialRampToValueAtTime(42, t + 0.34);
    subG.gain.setValueAtTime(0.28, t);
    subG.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    sub.connect(subG);
    subG.connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + 0.37);

    // 2. Crisp 16-bit cyan/emerald frequency sweep (320 Hz -> 1480 Hz -> 640 Hz)
    const pulse = this.ctx.createOscillator();
    const pulseG = this.ctx.createGain();
    pulse.type = 'triangle';
    pulse.frequency.setValueAtTime(320, t);
    pulse.frequency.exponentialRampToValueAtTime(1480, t + 0.11);
    pulse.frequency.exponentialRampToValueAtTime(640, t + 0.28);
    pulseG.gain.setValueAtTime(0.2, t);
    pulseG.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    pulse.connect(pulseG);
    pulseG.connect(this.sfxGain);
    pulse.start(t);
    pulse.stop(t + 0.31);

    // 3. High-frequency electric arc crackle
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2800, t);
      bp.Q.value = 2.2;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.14, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      src.start(t);
      src.stop(t + 0.23);
    }
  }

  public playPitPickup(kind: 'gas' | 'hp' = 'gas'): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;
    const notes = kind === 'gas' ? [523.25, 659.25, 783.99] : [587.33, 739.99, 987.77];

    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = kind === 'gas' ? 'triangle' : 'square';
      const start = t + i * 0.042;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(kind === 'gas' ? 0.16 : 0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.1);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + 0.11);
    });
  }

  public playPitStopDriveThru(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    // 1. Quick pneumatic pit-crew zip (filtered white noise burst)
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, t);
      bp.frequency.exponentialRampToValueAtTime(3400, t + 0.12);
      bp.Q.value = 3.0;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.14, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      src.start(t);
      src.stop(t + 0.15);
    }

    // 2. Warm arcade full-tank & repair 4-note rising fanfare (C5 -> E5 -> G5 -> C6)
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === notes.length - 1 ? 'square' : 'triangle';
      const start = t + 0.04 + i * 0.055;
      const dur = i === notes.length - 1 ? 0.24 : 0.1;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(i === notes.length - 1 ? 0.15 : 0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    });
  }

  public playRepairBayWrenchSfx(): void {
    if (!this.ctx || !this.sfxGain || this.sfxMuted) return;
    const t = this.ctx.currentTime;

    // 1. Two-pulse pneumatic impact wrench ("zip-zip")
    const pulseOffsets = [0, 0.105];
    for (let p = 0; p < pulseOffsets.length; p++) {
      const start = t + pulseOffsets[p];

      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1900, start);
        bp.frequency.exponentialRampToValueAtTime(3800, start + 0.065);
        bp.Q.value = 3.4;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.16, start);
        ng.gain.exponentialRampToValueAtTime(0.001, start + 0.075);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.sfxGain);
        src.start(start);
        src.stop(start + 0.08);
      }

      const mod = this.ctx.createOscillator();
      const modGain = this.ctx.createGain();
      const car = this.ctx.createOscillator();
      const carGain = this.ctx.createGain();

      mod.type = 'square';
      mod.frequency.setValueAtTime(64, start);
      modGain.gain.setValueAtTime(320, start);

      car.type = 'sawtooth';
      car.frequency.setValueAtTime(920, start);
      car.frequency.exponentialRampToValueAtTime(1480, start + 0.065);

      carGain.gain.setValueAtTime(0.09, start);
      carGain.gain.exponentialRampToValueAtTime(0.001, start + 0.072);

      mod.connect(modGain);
      modGain.connect(car.frequency);
      car.connect(carGain);
      carGain.connect(this.sfxGain);

      mod.start(start);
      car.start(start);
      mod.stop(start + 0.075);
      car.stop(start + 0.075);
    }

    // 2. Crisp metallic ratchet + clean chime confirmation
    const chimeNotes = [659.25, 987.77, 1318.51];
    for (let i = 0; i < chimeNotes.length; i++) {
      const start = t + 0.19 + i * 0.05;
      const dur = i === chimeNotes.length - 1 ? 0.2 : 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === chimeNotes.length - 1 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(chimeNotes[i], start);
      gain.gain.setValueAtTime(i === chimeNotes.length - 1 ? 0.16 : 0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + dur + 0.01);
    }
  }

  // ==================== HARDWARE-CLOCK LOOKAHEAD BGM SCHEDULER ====================

  private startTitleBgmLoop(): void {
    if (typeof window === 'undefined' || !this.ctx || !this.titleBgmGain) return;

    this.stopBGM();
    this.bgmMode = 'title';
    this.titleStep = 0;

    const now = this.ctx.currentTime;
    this.titleBgmGain.gain.cancelScheduledValues(now);
    this.titleBgmGain.gain.setValueAtTime(1, now);

    // 112 BPM driving night-highway 16-bit Top Gear style Menu & Garage theme
    const stepDurationSec = TITLE_STEP_DURATION_SEC;
    const scheduleAheadSec = 0.12;
    this.nextTitleTime = now + 0.03;

    // 64-step (4-bar) Am9 -> Fmaj7 -> G6 -> Em7 atmospheric night progression
    const bassPattern = [
      // Bar 1 (Am)
      55.0, 55.0, 110.0, 55.0, 55.0, 110.0, 55.0, 82.41,
      55.0, 55.0, 110.0, 55.0, 55.0, 82.41, 98.0, 110.0,
      // Bar 2 (F)
      43.65, 43.65, 87.31, 43.65, 43.65, 87.31, 43.65, 65.41,
      43.65, 43.65, 87.31, 43.65, 65.41, 73.42, 87.31, 65.41,
      // Bar 3 (G)
      49.0, 49.0, 98.0, 49.0, 49.0, 98.0, 49.0, 73.42,
      49.0, 49.0, 98.0, 49.0, 73.42, 82.41, 98.0, 73.42,
      // Bar 4 (Em -> E7)
      82.41, 82.41, 123.47, 82.41, 82.41, 123.47, 82.41, 98.0,
      73.42, 73.42, 65.41, 65.41, 61.74, 65.41, 73.42, 82.41,
    ];

    const leadPattern = [
      440.0, 0, 523.25, 0, 659.25, 0, 587.33, 523.25,
      440.0, 0, 392.0, 440.0, 523.25, 0, 0, 0,
      349.23, 0, 440.0, 0, 523.25, 0, 493.88, 440.0,
      392.0, 0, 349.23, 329.63, 349.23, 0, 0, 0,
      392.0, 0, 493.88, 0, 587.33, 0, 523.25, 493.88,
      440.0, 0, 392.0, 440.0, 493.88, 0, 0, 0,
      659.25, 0, 587.33, 0, 523.25, 0, 493.88, 440.0,
      392.0, 0, 440.0, 493.88, 523.25, 0, 493.88, 0,
    ];

    const chords: Record<number, number[]> = {
      0: [110.0, 164.81, 220.0, 246.94], // Am9
      16: [87.31, 130.81, 174.61, 220.0], // Fmaj7
      32: [98.0, 146.83, 196.0, 246.94], // G6
      48: [123.47, 164.81, 246.94, 293.66], // Em7
    };

    const scheduleTitleStep = (stepIdx: number, t: number) => {
      if (!this.ctx || !this.titleBgmGain || this.bgmMuted || this.hasCustomRadioTracks()) return;
      const subStep = stepIdx % 64;
      const bassFreq = bassPattern[subStep];
      const leadFreq = leadPattern[subStep];
      const chord = chords[subStep];

      // Deep pulsing 112 BPM 2-op FM Synth Bass
      const fm = getTitleFmBassParams(bassFreq);
      const bassCarrier = this.ctx.createOscillator();
      const bassMod = this.ctx.createOscillator();
      const bassModGain = this.ctx.createGain();
      const bassLp = this.ctx.createBiquadFilter();
      const bassG = this.ctx.createGain();

      bassCarrier.type = 'sawtooth';
      bassCarrier.frequency.setValueAtTime(fm.carrierHz, t);
      bassMod.type = 'sine';
      bassMod.frequency.setValueAtTime(fm.modHz, t);
      bassModGain.gain.setValueAtTime(fm.modIndexStart, t);
      bassModGain.gain.exponentialRampToValueAtTime(fm.modIndexEnd, t + 0.095);

      bassLp.type = 'lowpass';
      bassLp.frequency.setValueAtTime(fm.filterStartHz, t);
      bassLp.frequency.exponentialRampToValueAtTime(fm.filterEndHz, t + 0.12);
      bassLp.Q.value = 2.1;

      bassG.gain.setValueAtTime(0.01, t);
      bassG.gain.linearRampToValueAtTime(0.32, t + 0.008);
      bassG.gain.exponentialRampToValueAtTime(0.001, t + 0.128);

      bassMod.connect(bassModGain);
      bassModGain.connect(bassCarrier.frequency);
      bassCarrier.connect(bassLp);
      bassLp.connect(bassG);
      bassG.connect(this.titleBgmGain);
      this.trackTitleSource(bassCarrier);
      this.trackTitleSource(bassMod);
      bassCarrier.start(t);
      bassMod.start(t);
      bassCarrier.stop(t + 0.134);
      bassMod.stop(t + 0.134);

      // Atmospheric Top Gear-style twin-detuned night synth chords (1 bar @ 112 BPM)
      if (chord) {
        const dur = stepDurationSec * 16;
        const padLp = this.ctx.createBiquadFilter();
        padLp.type = 'lowpass';
        padLp.frequency.setValueAtTime(680, t);
        padLp.frequency.linearRampToValueAtTime(1220, t + dur * 0.48);
        padLp.frequency.linearRampToValueAtTime(640, t + dur);
        padLp.Q.value = 1.4;
        const padG = this.ctx.createGain();
        padG.gain.setValueAtTime(0.001, t);
        padG.gain.linearRampToValueAtTime(0.115, t + 0.18);
        padG.gain.setValueAtTime(0.09, t + dur * 0.72);
        padG.gain.exponentialRampToValueAtTime(0.001, t + dur);
        padLp.connect(padG);
        padG.connect(this.titleBgmGain);
        for (const f of chord) {
          const pOscA = this.ctx.createOscillator();
          pOscA.type = 'triangle';
          pOscA.frequency.setValueAtTime(f, t);
          pOscA.detune.setValueAtTime(-4, t);
          pOscA.connect(padLp);
          this.trackTitleSource(pOscA);
          pOscA.start(t);
          pOscA.stop(t + dur + 0.02);

          const pOscB = this.ctx.createOscillator();
          pOscB.type = 'sine';
          pOscB.frequency.setValueAtTime(f, t);
          pOscB.detune.setValueAtTime(4, t);
          pOscB.connect(padLp);
          this.trackTitleSource(pOscB);
          pOscB.start(t);
          pOscB.stop(t + dur + 0.02);
        }
      }

      // Expressive Top Gear night-highway synth melody
      if (leadFreq > 0) {
        const osc = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(leadFreq, t);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1550, t);
        lp.frequency.exponentialRampToValueAtTime(840, t + 0.24);
        g.gain.setValueAtTime(0.002, t);
        g.gain.linearRampToValueAtTime(0.13, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        osc.connect(lp);
        lp.connect(g);
        g.connect(this.titleBgmGain);
        this.trackTitleSource(osc);
        osc.start(t);
        osc.stop(t + 0.26);
      }

      // Tight 80s arcade kick & gated snare pulse
      if (subStep % 4 === 0) {
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(112, t);
        kick.frequency.exponentialRampToValueAtTime(36, t + 0.09);
        kg.gain.setValueAtTime(0.34, t);
        kg.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        kick.connect(kg);
        kg.connect(this.titleBgmGain);
        this.trackTitleSource(kick);
        kick.start(t);
        kick.stop(t + 0.105);
      }
      if (this.noiseBuffer && subStep % 16 === 8) {
        const sSrc = this.ctx.createBufferSource();
        sSrc.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1150;
        bp.Q.value = 1.4;
        const sg = this.ctx.createGain();
        sg.gain.setValueAtTime(0.14, t);
        sg.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        sSrc.connect(bp);
        bp.connect(sg);
        sg.connect(this.titleBgmGain);
        this.trackTitleSource(sSrc);
        sSrc.start(t);
        sSrc.stop(t + 0.11);
      }
    };

    this.titleTimerId = window.setInterval(() => {
      if (this.bgmMode !== 'title' || !this.ctx || !this.titleBgmGain || this.ctx.state !== 'running') return;
      const tNow = this.ctx.currentTime;
      if (this.nextTitleTime < tNow - 0.25) {
        this.nextTitleTime = tNow + 0.02;
      }
      while (this.nextTitleTime < tNow + scheduleAheadSec) {
        scheduleTitleStep(this.titleStep, this.nextTitleTime);
        this.nextTitleTime += stepDurationSec;
        this.titleStep = (this.titleStep + 1) % 64;
      }
    }, 25);
  }

  private startBgmLoop(crossfadeFromTitle = false): void {
    if (typeof window === 'undefined' || !this.ctx || !this.raceBgmGain || !this.titleBgmGain) return;

    const now = this.ctx.currentTime;
    this.stopRaceSourcesOnly();
    this.clearTitleFadeTimer();

    if (crossfadeFromTitle) {
      // Stop scheduling new title notes and smoothly crossfade title -> race over 0.5s
      if (this.titleTimerId !== null) {
        window.clearInterval(this.titleTimerId);
        this.titleTimerId = null;
      }
      this.titleBgmGain.gain.cancelScheduledValues(now);
      this.titleBgmGain.gain.setValueAtTime(this.titleBgmGain.gain.value, now);
      this.titleBgmGain.gain.linearRampToValueAtTime(0, now + TITLE_TO_RACE_CROSSFADE_SEC);

      this.raceBgmGain.gain.cancelScheduledValues(now);
      this.raceBgmGain.gain.setValueAtTime(0.001, now);
      this.raceBgmGain.gain.linearRampToValueAtTime(1, now + TITLE_TO_RACE_CROSSFADE_SEC);

      this.titleFadeTimerId = window.setTimeout(() => {
        this.stopTitleSourcesOnly();
      }, Math.round((TITLE_TO_RACE_CROSSFADE_SEC + 0.06) * 1000));
    } else {
      this.stopTitleSourcesOnly();
      this.raceBgmGain.gain.cancelScheduledValues(now);
      this.raceBgmGain.gain.setValueAtTime(1, now);
    }

    this.bgmMode = 'race';
    this.raceStep = 0;

    // 136 BPM 16th-note step duration anchored exclusively to AudioContext.currentTime
    // 20-bar (320-step) dynamic arrangement:
    // Part A (Bars 0..7, 128 steps) -> Part B (Bars 8..15, 128 steps) -> Break (Bars 16..19, 64 steps) -> Drop!
    const stepDurationSec = RACE_STEP_DURATION_SEC;
    const scheduleAheadSec = 0.12;
    this.nextRaceTime = now + 0.03;

    const bassSectionA = [
      // Bar 1 (Em)
      82.41, 82.41, 164.81, 82.41, 82.41, 123.47, 82.41, 164.81,
      82.41, 82.41, 146.83, 82.41, 98.0, 110.0, 123.47, 82.41,
      // Bar 2 (C)
      65.41, 65.41, 130.81, 65.41, 65.41, 98.0, 65.41, 130.81,
      65.41, 65.41, 110.0, 65.41, 98.0, 110.0, 130.81, 98.0,
      // Bar 3 (D)
      73.42, 73.42, 146.83, 73.42, 73.42, 110.0, 73.42, 146.83,
      73.42, 73.42, 123.47, 73.42, 110.0, 123.47, 146.83, 110.0,
      // Bar 4 (Bm -> C/D turnaround)
      61.74, 61.74, 123.47, 61.74, 61.74, 92.5, 61.74, 123.47,
      65.41, 65.41, 73.42, 73.42, 82.41, 98.0, 110.0, 73.42,
    ];

    const bassSectionB = [
      // Bar 1 (Am)
      55.0, 55.0, 110.0, 55.0, 55.0, 82.41, 55.0, 110.0,
      55.0, 55.0, 98.0, 55.0, 82.41, 98.0, 110.0, 82.41,
      // Bar 2 (F)
      43.65, 43.65, 87.31, 43.65, 65.41, 87.31, 43.65, 87.31,
      43.65, 43.65, 73.42, 43.65, 65.41, 73.42, 87.31, 65.41,
      // Bar 3 (G)
      49.0, 49.0, 98.0, 49.0, 73.42, 98.0, 49.0, 98.0,
      49.0, 49.0, 82.41, 49.0, 73.42, 82.41, 98.0, 73.42,
      // Bar 4 (Em -> B7 turnaround)
      82.41, 82.41, 123.47, 82.41, 73.42, 73.42, 65.41, 65.41,
      61.74, 61.74, 92.5, 61.74, 73.42, 82.41, 92.5, 73.42,
    ];

    const bassBreak = [
      // Tense 4-bar Bridge: Em -> C -> Am -> B7 pedal pulse
      82.41, 0, 82.41, 0, 82.41, 82.41, 0, 123.47,
      82.41, 0, 82.41, 0, 98.0, 0, 110.0, 0,
      65.41, 0, 65.41, 0, 65.41, 65.41, 0, 98.0,
      65.41, 0, 65.41, 0, 73.42, 0, 82.41, 0,
      55.0, 0, 55.0, 0, 55.0, 55.0, 0, 82.41,
      55.0, 0, 55.0, 0, 65.41, 0, 73.42, 0,
      61.74, 61.74, 123.47, 61.74, 61.74, 123.47, 61.74, 123.47,
      61.74, 123.47, 61.74, 123.47, 61.74, 123.47, 146.83, 155.56,
    ];

    const leadSectionA1 = [
      329.63, 0, 392.0, 0, 493.88, 0, 440.0, 392.0,
      329.63, 0, 293.66, 329.63, 392.0, 0, 0, 0,
      261.63, 0, 329.63, 0, 392.0, 0, 440.0, 392.0,
      329.63, 0, 293.66, 261.63, 293.66, 0, 0, 0,
      293.66, 0, 369.99, 0, 440.0, 0, 493.88, 440.0,
      392.0, 0, 369.99, 293.66, 329.63, 0, 0, 0,
      246.94, 0, 293.66, 0, 369.99, 0, 493.88, 440.0,
      392.0, 329.63, 369.99, 392.0, 440.0, 0, 392.0, 0,
    ];

    const leadSectionA2 = [
      329.63, 0, 493.88, 0, 587.33, 0, 523.25, 493.88,
      392.0, 0, 329.63, 392.0, 440.0, 0, 0, 0,
      261.63, 0, 392.0, 0, 493.88, 0, 523.25, 493.88,
      440.0, 0, 392.0, 329.63, 293.66, 0, 0, 0,
      293.66, 0, 440.0, 0, 587.33, 0, 523.25, 493.88,
      440.0, 0, 392.0, 369.99, 392.0, 0, 0, 0,
      493.88, 0, 440.0, 0, 392.0, 0, 369.99, 329.63,
      293.66, 329.63, 369.99, 392.0, 440.0, 0, 493.88, 0,
    ];

    const leadSectionB = [
      440.0, 0, 523.25, 0, 587.33, 0, 523.25, 440.0,
      392.0, 0, 329.63, 392.0, 440.0, 0, 0, 0,
      349.23, 0, 440.0, 0, 523.25, 0, 493.88, 440.0,
      392.0, 0, 349.23, 329.63, 349.23, 0, 0, 0,
      392.0, 0, 493.88, 0, 587.33, 0, 523.25, 493.88,
      440.0, 0, 392.0, 349.23, 392.0, 0, 0, 0,
      329.63, 0, 392.0, 0, 493.88, 0, 440.0, 392.0,
      369.99, 0, 329.63, 293.66, 329.63, 0, 0, 0,
    ];

    // Part B counter-melody arpeggiated synth (16th-note weave complementary to Section B chords)
    const arpSectionB = [
      220.0, 261.63, 329.63, 440.0, 329.63, 261.63, 220.0, 329.63,
      220.0, 261.63, 329.63, 440.0, 392.0, 329.63, 261.63, 329.63,
      174.61, 220.0, 261.63, 349.23, 261.63, 220.0, 174.61, 261.63,
      174.61, 220.0, 261.63, 349.23, 329.63, 261.63, 220.0, 261.63,
      196.0, 246.94, 293.66, 392.0, 293.66, 246.94, 196.0, 293.66,
      196.0, 246.94, 293.66, 392.0, 349.23, 293.66, 246.94, 293.66,
      164.81, 196.0, 246.94, 329.63, 246.94, 196.0, 164.81, 246.94,
      185.0, 246.94, 311.13, 369.99, 311.13, 246.94, 185.0, 246.94,
    ];

    const chordVoicingsA: Record<number, number[]> = {
      0: [164.81, 196.0, 246.94], // Em
      16: [130.81, 164.81, 196.0], // C
      32: [146.83, 185.0, 220.0], // D
      48: [123.47, 146.83, 185.0], // Bm
      56: [130.81, 164.81, 220.0], // C/D
    };

    const chordVoicingsB: Record<number, number[]> = {
      0: [110.0, 130.81, 164.81], // Am
      16: [87.31, 130.81, 174.61], // F
      32: [98.0, 146.83, 196.0], // G
      48: [164.81, 196.0, 246.94], // Em
      56: [123.47, 155.56, 185.0], // B7
    };

    const chordVoicingsBreak: Record<number, number[]> = {
      0: [164.81, 196.0, 246.94, 293.66], // Em7 tense pad
      16: [130.81, 164.81, 196.0, 246.94], // Cmaj7
      32: [110.0, 130.81, 164.81, 196.0], // Am7
      48: [123.47, 155.56, 185.0, 246.94], // B7sus4 tension before Drop
    };

    const scheduleStep = (stepIdx: number, t: number) => {
      if (!this.ctx || !this.raceBgmGain || this.bgmMuted || this.hasCustomRadioTracks()) return;
      const globalStep = stepIdx % RACE_TOTAL_STEPS;
      const section = getRaceArrangementSection(globalStep);
      const subStep = globalStep % 64;
      const phraseIndex = Math.floor(globalStep / 64); // 0..4

      const sectorProf = getSectorSynthProfile(this.raceSector);
      const wantedProf = getWantedFilterScale(this.raceWantedLevel, this.racePoliceActive);
      const pitchMul = sectorProf.pitchRatio;

      const rawBassFreq =
        section === 'B'
          ? bassSectionB[subStep]
          : section === 'break'
          ? bassBreak[subStep]
          : bassSectionA[subStep];
      const bassFreq = rawBassFreq > 0 ? rawBassFreq * pitchMul : 0;

      const rawChord =
        section === 'B'
          ? chordVoicingsB[subStep]
          : section === 'break'
          ? chordVoicingsBreak[subStep]
          : chordVoicingsA[subStep];

      const rawLeadFreq =
        section === 'B'
          ? leadSectionB[subStep]
          : section === 'break'
          ? 0
          : phraseIndex === 1
          ? leadSectionA2[subStep]
          : leadSectionA1[subStep];
      const leadFreq = rawLeadFreq > 0 ? rawLeadFreq * pitchMul : 0;
      const arpFreq = section === 'B' ? arpSectionB[subStep] * pitchMul : 0;

      // 0. DROP Impact (Crash Cymbal + Sub Boom at step 0 returning from Break or initial drop)
      if (isRaceDropStep(globalStep) && stepIdx > 0 && this.noiseBuffer) {
        const crash = this.ctx.createBufferSource();
        crash.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 3200;
        const cg = this.ctx.createGain();
        cg.gain.setValueAtTime(0.24, t);
        cg.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
        crash.connect(hp);
        hp.connect(cg);
        cg.connect(this.raceBgmGain);
        this.trackRaceSource(crash);
        crash.start(t);
        crash.stop(t + 0.55);
      }

      // 1. Pulsing Low-Octave FM Synth Bass (filtered & tense during Break)
      if (bassFreq > 0) {
        const bassCarrier = this.ctx.createOscillator();
        const bassMod = this.ctx.createOscillator();
        const bassModGain = this.ctx.createGain();
        const bassLp = this.ctx.createBiquadFilter();
        const bassG = this.ctx.createGain();

        const breakSweep = section === 'break' ? subStep / 63 : 0;
        const bassTopCutoff =
          (section === 'break' ? 210 + breakSweep * 360 : 460) * wantedProf.cutoffScale;

        bassCarrier.type = 'sawtooth';
        bassCarrier.frequency.setValueAtTime(bassFreq, t);
        bassMod.type = 'sine';
        bassMod.frequency.setValueAtTime(bassFreq * 2, t);
        bassModGain.gain.setValueAtTime(bassFreq * (section === 'break' ? 0.35 : 0.85), t);
        bassModGain.gain.exponentialRampToValueAtTime(1, t + 0.08);

        bassLp.type = 'lowpass';
        bassLp.frequency.setValueAtTime(bassTopCutoff, t);
        bassLp.frequency.exponentialRampToValueAtTime(170 * wantedProf.cutoffScale, t + 0.095);
        bassLp.Q.value = section === 'break' ? 3.2 : 1.9;

        bassG.gain.setValueAtTime(0.01, t);
        bassG.gain.linearRampToValueAtTime(section === 'break' ? 0.25 : 0.32, t + 0.008);
        bassG.gain.exponentialRampToValueAtTime(0.001, t + 0.105);

        bassMod.connect(bassModGain);
        bassModGain.connect(bassCarrier.frequency);
        bassCarrier.connect(bassLp);
        bassLp.connect(bassG);
        bassG.connect(this.raceBgmGain);
        this.trackRaceSource(bassCarrier);
        this.trackRaceSource(bassMod);
        bassCarrier.start(t);
        bassMod.start(t);
        bassCarrier.stop(t + 0.11);
        bassMod.stop(t + 0.11);
      }

      // 2. Smooth ADSR Synthwave Pad Chords (tense rising pad in Break)
      if (rawChord) {
        const padLp = this.ctx.createBiquadFilter();
        padLp.type = 'lowpass';
        if (section === 'break') {
          const padOpen = 520 + (subStep / 48) * 950;
          padLp.frequency.setValueAtTime(padOpen * wantedProf.cutoffScale, t);
          padLp.frequency.linearRampToValueAtTime((padOpen + 550) * wantedProf.cutoffScale, t + 1.5);
          padLp.Q.value = 2.6;
        } else {
          padLp.frequency.value = (section === 'B' ? 1280 : 1120) * wantedProf.cutoffScale;
        }
        const padG = this.ctx.createGain();
        const dur = subStep === 48 || subStep === 56 ? 0.84 : 1.62;
        padG.gain.setValueAtTime(0.001, t);
        padG.gain.linearRampToValueAtTime(section === 'break' ? 0.13 : 0.11, t + 0.06);
        padG.gain.setValueAtTime(0.09, t + dur * 0.65);
        padG.gain.exponentialRampToValueAtTime(0.001, t + dur);

        padLp.connect(padG);
        padG.connect(this.raceBgmGain);

        for (const f of rawChord) {
          const pOsc = this.ctx.createOscillator();
          pOsc.type = 'triangle';
          pOsc.frequency.setValueAtTime(f * pitchMul, t);
          pOsc.connect(padLp);
          this.trackRaceSource(pOsc);
          pOsc.start(t);
          pOsc.stop(t + dur + 0.02);
        }
      }

      // 3. Sector-Evolving Lead Melody (Parts A & B)
      if (leadFreq > 0) {
        const leadOsc = this.ctx.createOscillator();
        const leadSub = this.ctx.createOscillator();
        const leadLp = this.ctx.createBiquadFilter();
        const leadG = this.ctx.createGain();

        leadOsc.type = sectorProf.leadWave;
        leadOsc.frequency.setValueAtTime(leadFreq, t);
        leadSub.type = 'sine';
        leadSub.frequency.setValueAtTime(leadFreq * 0.5, t);

        const subGain = this.ctx.createGain();
        subGain.gain.value = 0.24;

        leadLp.type = 'lowpass';
        leadLp.frequency.setValueAtTime(sectorProf.leadCutoffBase * wantedProf.cutoffScale, t);
        leadLp.frequency.exponentialRampToValueAtTime(860 * wantedProf.cutoffScale, t + 0.18);

        leadG.gain.setValueAtTime(0.002, t);
        leadG.gain.linearRampToValueAtTime(
          sectorProf.leadWave === 'triangle' ? 0.145 : 0.105,
          t + 0.018
        );
        leadG.gain.exponentialRampToValueAtTime(0.001, t + 0.19);

        leadOsc.connect(leadLp);
        leadSub.connect(subGain);
        subGain.connect(leadLp);
        leadLp.connect(leadG);
        leadG.connect(this.raceBgmGain);

        this.trackRaceSource(leadOsc);
        this.trackRaceSource(leadSub);
        leadOsc.start(t);
        leadSub.start(t);
        leadOsc.stop(t + 0.2);
        leadSub.stop(t + 0.2);
      }

      // 3b. Part B Counter-Melody Arpeggiated Synth
      if (arpFreq > 0) {
        const arpOsc = this.ctx.createOscillator();
        const arpLp = this.ctx.createBiquadFilter();
        const arpG = this.ctx.createGain();

        arpOsc.type = sectorProf.arpWave;
        arpOsc.frequency.setValueAtTime(arpFreq, t);

        arpLp.type = 'lowpass';
        arpLp.frequency.setValueAtTime(1400 * wantedProf.cutoffScale, t);
        arpLp.frequency.exponentialRampToValueAtTime(620 * wantedProf.cutoffScale, t + 0.085);

        arpG.gain.setValueAtTime(0.002, t);
        arpG.gain.linearRampToValueAtTime(0.058 * sectorProf.arpGainScale, t + 0.008);
        arpG.gain.exponentialRampToValueAtTime(0.001, t + 0.092);

        arpOsc.connect(arpLp);
        arpLp.connect(arpG);
        arpG.connect(this.raceBgmGain);
        this.trackRaceSource(arpOsc);
        arpOsc.start(t);
        arpOsc.stop(t + 0.098);
      }

      // 4. Dry Punchy Kick (omitted completely during Break so Drop hits hard!)
      const isPhraseFill = subStep >= 60;
      if (section !== 'break' && subStep % 4 === 0) {
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(isRaceDropStep(globalStep) ? 138 : 122, t);
        kick.frequency.exponentialRampToValueAtTime(36, t + 0.085);
        kg.gain.setValueAtTime(isRaceDropStep(globalStep) ? 0.48 : 0.42, t);
        kg.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
        kick.connect(kg);
        kg.connect(this.raceBgmGain);
        this.trackRaceSource(kick);
        kick.start(t);
        kick.stop(t + 0.1);
      }

      // 5. Tight Snare, Phrase-End Tom Fill, Break Pre-Drop Snare Build & Closed Hat
      if (this.noiseBuffer) {
        if (section === 'break') {
          // Rising snare roll in final bar (steps 48..63 of Break) preparing the Drop
          if (subStep >= 48 && (subStep < 56 ? subStep % 2 === 0 : true)) {
            const buildNorm = (subStep - 48) / 15;
            const sSrc = this.ctx.createBufferSource();
            sSrc.buffer = this.noiseBuffer;
            const bp = this.ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.value = 1100 + buildNorm * 900;
            bp.Q.value = 1.5;
            const sg = this.ctx.createGain();
            sg.gain.setValueAtTime(0.06 + buildNorm * 0.16, t);
            sg.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
            sSrc.connect(bp);
            bp.connect(sg);
            sg.connect(this.raceBgmGain);
            this.trackRaceSource(sSrc);
            sSrc.start(t);
            sSrc.stop(t + 0.07);
          }
        } else if (isPhraseFill && subStep % 2 === 0) {
          const tom = this.ctx.createOscillator();
          const tg = this.ctx.createGain();
          tom.type = 'triangle';
          const pitch = subStep === 60 ? 150 : 122;
          tom.frequency.setValueAtTime(pitch, t);
          tom.frequency.exponentialRampToValueAtTime(62, t + 0.08);
          tg.gain.setValueAtTime(0.18, t);
          tg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
          tom.connect(tg);
          tg.connect(this.raceBgmGain);
          this.trackRaceSource(tom);
          tom.start(t);
          tom.stop(t + 0.095);
        } else if (subStep % 8 === 4) {
          const sSrc = this.ctx.createBufferSource();
          sSrc.buffer = this.noiseBuffer;
          const bp = this.ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1280 * wantedProf.cutoffScale;
          bp.Q.value = 1.4;
          const sg = this.ctx.createGain();
          sg.gain.setValueAtTime(0.17, t);
          sg.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
          sSrc.connect(bp);
          bp.connect(sg);
          sg.connect(this.raceBgmGain);
          this.trackRaceSource(sSrc);
          sSrc.start(t);
          sSrc.stop(t + 0.085);

          const body = this.ctx.createOscillator();
          const bg = this.ctx.createGain();
          body.type = 'triangle';
          body.frequency.setValueAtTime(168, t);
          body.frequency.exponentialRampToValueAtTime(92, t + 0.05);
          bg.gain.setValueAtTime(0.13, t);
          bg.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
          body.connect(bg);
          bg.connect(this.raceBgmGain);
          this.trackRaceSource(body);
          body.start(t);
          body.stop(t + 0.065);
        } else if (subStep % 2 === 1) {
          const hSrc = this.ctx.createBufferSource();
          hSrc.buffer = this.noiseBuffer;
          const bp = this.ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 4200 * wantedProf.cutoffScale;
          bp.Q.value = 1.8;
          const hg = this.ctx.createGain();
          hg.gain.setValueAtTime(0.028 * wantedProf.hatScale, t);
          hg.gain.exponentialRampToValueAtTime(0.001, t + 0.026);
          hSrc.connect(bp);
          bp.connect(hg);
          hg.connect(this.raceBgmGain);
          this.trackRaceSource(hSrc);
          hSrc.start(t);
          hSrc.stop(t + 0.03);
        }
      }
    };

    // High-precision lookahead scheduler polling every 25ms (continues muffled during Pause)
    this.raceTimerId = window.setInterval(() => {
      if (
        this.bgmMode !== 'race' ||
        (!this.running && !this.isMusicMuffled) ||
        this.hasCustomRadioTracks() ||
        !this.ctx ||
        !this.raceBgmGain ||
        this.ctx.state !== 'running'
      ) {
        return;
      }
      const tNow = this.ctx.currentTime;
      if (this.nextRaceTime < tNow - 0.25) {
        this.nextRaceTime = tNow + 0.02;
      }
      while (this.nextRaceTime < tNow + scheduleAheadSec) {
        scheduleStep(this.raceStep, this.nextRaceTime);
        this.nextRaceTime += stepDurationSec;
        this.raceStep = (this.raceStep + 1) % RACE_TOTAL_STEPS;
      }
    }, 25);
  }
}
