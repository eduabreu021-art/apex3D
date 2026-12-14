import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GameHud,
  LandscapeLeftHud,
  LandscapeRightHud,
  RadioOnAirToast,
  TouchControlsDeck,
} from './components/GameHud';
import { GarageOverlay } from './components/GarageOverlay';
import { ModeSetupOverlay } from './components/ModeSetupOverlay';
import { StatusModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { TrackSelectOverlay } from './components/TrackSelectOverlay';
import { RadioStateSnapshot } from './game/audio';
import { RoadFighterEngine } from './game/engine';
import { GamepadMappedControls, pollFirstConnectedGamepad } from './game/gamepad';
import {
  DIFFICULTY_OPTIONS,
  GAME_MODE_OPTIONS,
  getFirstSelectableStage,
  isStageUnlockedForMode,
  loadStageRecords,
  loadUnlockedCampaignStage,
} from './game/menuState';
import { loadHighScore, loadUnlockedTakedownStage } from './game/physics';
import { ALL_CARS, NEON_OPTIONS, STAGE_ORDER, STAGES } from './game/stages';
import {
  SteerSensitivity,
  cycleSteerSensitivity,
  isValidSteerSensitivity,
} from './game/touchControls';
import {
  WeatherOverrideMode,
  cycleWeatherOverrideMode,
  isValidWeatherOverrideMode,
} from './game/renderer3d';
import {
  runSaveMigrationV3,
  runSaveMigrationV4,
  runSaveMigrationV5TheRun,
} from './game/saveMigration';
import {
  loadEconomyState,
  resetEconomyState,
  runEconomySaveMigration,
  saveEconomyState,
} from './game/economy';
import { BonusTrackId, EconomyState, GameSettings, HudSnapshot, MenuStep, StageId } from './game/types';
import { isBonusTrackUnlocked, isCarUnlocked, loadUnlockState } from './game/unlocks';

// Execute one-time safe save migrations (v3: 30 tracks, v4: tactical campaign mastery, v5: The Run #100->#1 rank, economy: CR$ & Scrap) before reading persisted state
runSaveMigrationV3();
runSaveMigrationV4();
runSaveMigrationV5TheRun();
runEconomySaveMigration();

function detectLandscape(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth > window.innerHeight && window.innerWidth >= 560;
}

function detectShortLandscape(): boolean {
  if (typeof window === 'undefined') return false;
  return detectLandscape() && window.innerHeight < 600;
}

const INITIAL_UNLOCKS = loadUnlockState();
const INITIAL_ECONOMY = loadEconomyState();

const INITIAL_SETTINGS: GameSettings = {
  mode: 'arcade',
  mirrorMode: false,
  difficultySystem: 'standard',
  standardDifficulty: 'medium',
  carId: 'apex_gt96',
  neonColor: 'green',
  takedownStartStage: 1,
  selectedStage: 1,
  bonusTrackId: null,
  transmission: 'MANUAL',
};

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  stageId: 1,
  bonusTrackId: null,
  stageName: STAGES[1].name,
  mode: 'arcade',
  mirrorMode: false,
  difficultySystem: 'standard',
  standardDifficulty: 'medium',
  carId: 'apex_gt96',
  neonColor: 'green',
  sectorCount: 1,
  totalDistanceKm: 0,
  wantedLevel: 1,
  unlockedTakedownStage: loadUnlockedTakedownStage(),
  unlockedCampaignStage: loadUnlockedCampaignStage(),
  stageRecords: loadStageRecords(),
  unlockedCars: INITIAL_UNLOCKS.unlockedCars,
  unlockedBonusTracks: INITIAL_UNLOCKS.unlockedBonusTracks,
  newlyUnlockedCars: [],
  newlyUnlockedBonusTracks: [],
  rival: null,
  nemesisHud: null,
  hudStaticActive: false,
  speedKmh: 0,
  rpm: 0.1,
  gear: 'LO',
  transmission: 'MANUAL',
  fuel: 100,
  nos: 40,
  nosActive: false,
  score: 0,
  highScore: loadHighScore(),
  progress: 0,
  skidDir: 0,
  lowTorqueWarning: false,
  lowFuelWarning: false,
  policePursuitActive: false,
  narrowRoadActive: false,
  isRaining: false,
  stageTimeSec: 0,
  crashesInStage: 0,
  policeNeutralizedCount: 0,
  endReason: null,
  jammerReady: true,
  jammerCharge: 100,
  jammerCooldownSec: 0,
  jammerActive: false,
  bannerText: null,
  tutorialEnabled: true,
  credits: INITIAL_ECONOMY.credits,
  scrap: INITIAL_ECONOMY.scrap,
  lastRewardBreakdown: null,
};

interface UserPreferences {
  crtEnabled: boolean;
  autoGas: boolean;
  bgmMuted: boolean;
  sfxMuted: boolean;
  engineMuted: boolean;
  brightnessPct: number;
  vividColors: boolean;
  vibrationEnabled: boolean;
  steerSensitivity: SteerSensitivity;
  weatherOverride: WeatherOverrideMode;
  tutorialEnabled: boolean;
}

const USER_PREFS_STORAGE_KEY = 'apex96_user_prefs_v2';

function loadUserPreferences(): UserPreferences {
  const defaults: UserPreferences = {
    crtEnabled: false,
    autoGas: false,
    bgmMuted: false,
    sfxMuted: false,
    engineMuted: false,
    brightnessPct: 100,
    vividColors: true,
    vibrationEnabled: true,
    steerSensitivity: 'standard',
    weatherOverride: 'auto',
    tutorialEnabled: true,
  };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return defaults;
    const raw = window.localStorage.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      crtEnabled: typeof parsed.crtEnabled === 'boolean' ? parsed.crtEnabled : false,
      autoGas: typeof parsed.autoGas === 'boolean' ? parsed.autoGas : false,
      bgmMuted: typeof parsed.bgmMuted === 'boolean' ? parsed.bgmMuted : false,
      sfxMuted: typeof parsed.sfxMuted === 'boolean' ? parsed.sfxMuted : false,
      engineMuted: typeof parsed.engineMuted === 'boolean' ? parsed.engineMuted : false,
      brightnessPct:
        typeof parsed.brightnessPct === 'number' && parsed.brightnessPct >= 70 && parsed.brightnessPct <= 150
          ? parsed.brightnessPct
          : 100,
      vividColors: typeof parsed.vividColors === 'boolean' ? parsed.vividColors : true,
      vibrationEnabled: typeof parsed.vibrationEnabled === 'boolean' ? parsed.vibrationEnabled : true,
      steerSensitivity: isValidSteerSensitivity(parsed.steerSensitivity)
        ? parsed.steerSensitivity
        : 'standard',
      weatherOverride: isValidWeatherOverrideMode(parsed.weatherOverride)
        ? parsed.weatherOverride
        : 'auto',
      tutorialEnabled: typeof parsed.tutorialEnabled === 'boolean' ? parsed.tutorialEnabled : true,
    };
  } catch {
    return defaults;
  }
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playfieldRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RoadFighterEngine | null>(null);

  const initialPrefs = useRef<UserPreferences>(loadUserPreferences()).current;

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [economy, setEconomy] = useState<EconomyState>(INITIAL_ECONOMY);
  const [garageStartInWorkshop, setGarageStartInWorkshop] = useState<boolean>(false);
  const [menuStep, setMenuStep] = useState<MenuStep>('title');
  const [modeSection, setModeSection] = useState<number>(0);
  const [settings, setSettings] = useState<GameSettings>(INITIAL_SETTINGS);
  const [bgmMuted, setBgmMuted] = useState<boolean>(initialPrefs.bgmMuted);
  const [sfxMuted, setSfxMuted] = useState<boolean>(initialPrefs.sfxMuted);
  const [engineMuted, setEngineMuted] = useState<boolean>(initialPrefs.engineMuted);
  const radioFileInputRef = useRef<HTMLInputElement | null>(null);
  const [radioState, setRadioState] = useState<RadioStateSnapshot>({
    tracks: [],
    currentIndex: 0,
    currentTitle: null,
    isPlaying: false,
    hasTracks: false,
    hasLocalTracks: false,
    bgmMuted: initialPrefs.bgmMuted,
    engineMuted: initialPrefs.engineMuted,
    trackChangeSeq: 0,
  });
  const [hudRadioPanelOpen, setHudRadioPanelOpen] = useState<boolean>(false);
  const [crtEnabled, setCrtEnabled] = useState<boolean>(initialPrefs.crtEnabled);
  const [autoGas, setAutoGas] = useState<boolean>(initialPrefs.autoGas);
  const [brightnessPct, setBrightnessPct] = useState<number>(initialPrefs.brightnessPct);
  const [vividColors, setVividColors] = useState<boolean>(initialPrefs.vividColors);
  const [vibrationEnabled, setVibrationEnabled] = useState<boolean>(initialPrefs.vibrationEnabled);
  const [steerSensitivity, setSteerSensitivity] = useState<SteerSensitivity>(
    initialPrefs.steerSensitivity
  );
  const [weatherOverride, setWeatherOverride] = useState<WeatherOverrideMode>(
    initialPrefs.weatherOverride
  );
  const [tutorialEnabled, setTutorialEnabled] = useState<boolean>(initialPrefs.tutorialEnabled);
  const [isLandscape, setIsLandscape] = useState<boolean>(detectLandscape);
  const [isShortLandscape, setIsShortLandscape] = useState<boolean>(detectShortLandscape);
  const [gamepadActive, setGamepadActive] = useState(false);

  const menuStepRef = useRef<MenuStep>(menuStep);
  menuStepRef.current = menuStep;
  const modeSectionRef = useRef<number>(modeSection);
  modeSectionRef.current = modeSection;
  const settingsRef = useRef<GameSettings>(settings);
  settingsRef.current = settings;
  const hudRef = useRef<HudSnapshot>(hud);
  hudRef.current = hud;

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const prefs: UserPreferences = {
          crtEnabled,
          autoGas,
          bgmMuted,
          sfxMuted,
          engineMuted,
          brightnessPct,
          vividColors,
          vibrationEnabled,
          steerSensitivity,
          weatherOverride,
          tutorialEnabled,
        };
        window.localStorage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [
    crtEnabled,
    autoGas,
    bgmMuted,
    sfxMuted,
    engineMuted,
    brightnessPct,
    vividColors,
    vibrationEnabled,
    steerSensitivity,
    weatherOverride,
    tutorialEnabled,
  ]);

  // Track responsive portrait / landscape transitions
  useEffect(() => {
    const updateOrientation = () => {
      setIsLandscape(detectLandscape());
      setIsShortLandscape(detectShortLandscape());
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  // Sync game state to document.body.dataset.state for accessibility & automation
  useEffect(() => {
    const mapped =
      hud.phase === 'stage_clear' || hud.phase === 'victory' || hud.phase === 'gameover'
        ? 'gameover'
        : hud.phase === 'garage'
        ? 'title'
        : hud.phase;
    document.body.dataset.state = mapped;
  }, [hud.phase]);

  // Mount isolated 60 FPS Canvas2D game engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let lastHudCommitMs = 0;
    const HUD_THROTTLE_MS = 66; // Max ~15 updates/sec for continuous telemetry

    const engine = new RoadFighterEngine(canvas, (snapshot) => {
      const now = performance.now();
      const prev = hudRef.current;
      const prevExt = prev as HudSnapshot & { tcsEnabled?: boolean; driveMode?: string };
      const nextExt = snapshot as HudSnapshot & { tcsEnabled?: boolean; driveMode?: string };
      const immediate =
        snapshot.phase !== 'playing' ||
        prev.phase !== snapshot.phase ||
        prev.mode !== snapshot.mode ||
        prev.stageId !== snapshot.stageId ||
        prev.gear !== snapshot.gear ||
        prevExt.driveMode !== nextExt.driveMode ||
        prevExt.tcsEnabled !== nextExt.tcsEnabled ||
        prev.nosActive !== snapshot.nosActive ||
        prev.jammerActive !== snapshot.jammerActive ||
        prev.jammerReady !== snapshot.jammerReady ||
        prev.splitFlashActive !== snapshot.splitFlashActive ||
        prev.rankPassEvent !== snapshot.rankPassEvent ||
        prev.endReason !== snapshot.endReason;

      if (immediate || now - lastHudCommitMs >= HUD_THROTTLE_MS) {
        lastHudCommitMs = now;
        hudRef.current = snapshot;
        setHud(snapshot);
      }
    });
    engine.audio.setBgmMuted(initialPrefs.bgmMuted);
    engine.audio.setSfxMuted(initialPrefs.sfxMuted);
    engine.audio.setEngineMuted(initialPrefs.engineMuted);
    const unsubscribeRadio = engine.audio.subscribeRadioState((snap) => {
      setRadioState(snap);
    });
    engine.setAutoGas(initialPrefs.autoGas);
    engine.setSteerSensitivity(initialPrefs.steerSensitivity);
    engine.setWeatherOverride(initialPrefs.weatherOverride);
    engine.setTutorialEnabled(initialPrefs.tutorialEnabled);
    engineRef.current = engine;
    engine.startLoop();

    // Support ?autostart=1 (&mode=time_attack|arcade|takedown|endless) without triggering browser autoplay warning
    const params = new URLSearchParams(window.location.search);
    let unlockOnGesture: (() => void) | null = null;
    if (params.get('autostart') === '1') {
      const reqMode = params.get('mode');
      if (
        reqMode === 'time_attack' ||
        reqMode === 'arcade' ||
        reqMode === 'takedown' ||
        reqMode === 'endless'
      ) {
        const nextSettings: GameSettings = {
          ...settingsRef.current,
          mode: reqMode,
        };
        settingsRef.current = nextSettings;
        setSettings(nextSettings);
        engine.updateSettings(nextSettings);
      }
      engine.startNewGame({ silentAudio: true });
      unlockOnGesture = () => {
        if (engine.getPhase() === 'playing') {
          engine.audio.startGameplayAudio();
        }
        window.removeEventListener('pointerdown', unlockOnGesture!);
        window.removeEventListener('keydown', unlockOnGesture!);
      };
      window.addEventListener('pointerdown', unlockOnGesture, { once: true });
      window.addEventListener('keydown', unlockOnGesture, { once: true });
    }

    const host = playfieldRef.current;
    let observer: ResizeObserver | null = null;
    const syncHiDpiCanvasBuffer = (displayW: number, displayH: number) => {
      const safeW = Math.max(1, displayW);
      const safeH = Math.max(1, displayH);
      engine.resize(safeW, safeH);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetPhysicalW = Math.max(1, Math.round(safeW * dpr));
      const targetPhysicalH = Math.max(1, Math.round(safeH * dpr));
      if (canvas.width !== targetPhysicalW || canvas.height !== targetPhysicalH) {
        canvas.width = targetPhysicalW;
        canvas.height = targetPhysicalH;
      }
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.imageRendering = 'auto';
    };

    if (host) {
      const rect = host.getBoundingClientRect();
      syncHiDpiCanvasBuffer(rect.width, rect.height);
      observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          syncHiDpiCanvasBuffer(entry.contentRect.width, entry.contentRect.height);
        }
      });
      observer.observe(host);
    }

    const preventTouchMenu = (ev: Event) => {
      ev.preventDefault();
    };
    canvas.addEventListener('contextmenu', preventTouchMenu);
    canvas.addEventListener('touchstart', preventTouchMenu, { passive: false });
    canvas.addEventListener('touchmove', preventTouchMenu, { passive: false });

    return () => {
      canvas.removeEventListener('contextmenu', preventTouchMenu);
      canvas.removeEventListener('touchstart', preventTouchMenu);
      canvas.removeEventListener('touchmove', preventTouchMenu);
      observer?.disconnect();
      if (unlockOnGesture) {
        window.removeEventListener('pointerdown', unlockOnGesture);
        window.removeEventListener('keydown', unlockOnGesture);
      }
      unsubscribeRadio();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Unlock and play 16-bit Opening Theme on first user interaction while in pre-race menus
  useEffect(() => {
    if (hud.phase !== 'title' && hud.phase !== 'garage') return;
    const startOpeningTheme = () => {
      const engine = engineRef.current;
      if (!engine) return;
      const ph = engine.getPhase();
      if (ph === 'title' || ph === 'garage') {
        engine.audio.startTitleTheme();
      }
    };
    window.addEventListener('pointerdown', startOpeningTheme, { once: true });
    window.addEventListener('touchstart', startOpeningTheme, { once: true });
    window.addEventListener('keydown', startOpeningTheme, { once: true });
    return () => {
      window.removeEventListener('pointerdown', startOpeningTheme);
      window.removeEventListener('touchstart', startOpeningTheme);
      window.removeEventListener('keydown', startOpeningTheme);
    };
  }, [hud.phase]);

  const handlePressStartFromTitle = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.startTitleTheme();
    engineRef.current?.audio.playUiStart();
    setModeSection(0);
    setMenuStep('mode');
  }, []);

  const handleGoToTitle = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiToggle();
    engineRef.current?.returnToTitle();
    setMenuStep('title');
  }, []);

  // Keep React economy state synced whenever the engine credits post-race CR$ / Sucata
  useEffect(() => {
    setEconomy((prev) => {
      if (
        (hud.credits === undefined || hud.credits === prev.credits) &&
        (hud.scrap === undefined || hud.scrap === prev.scrap)
      ) {
        return prev;
      }
      return loadEconomyState();
    });
  }, [hud.credits, hud.scrap]);

  const handleUpdateEconomy = useCallback((next: EconomyState) => {
    const saved = saveEconomyState(next);
    setEconomy(saved);
    setHud((prev) => ({
      ...prev,
      credits: saved.credits,
      scrap: saved.scrap,
    }));
  }, []);

  const handleGarageUiSound = useCallback((kind: 'toggle' | 'confirm') => {
    if (kind === 'confirm') {
      engineRef.current?.audio.playUiStart();
    } else {
      engineRef.current?.audio.playUiToggle();
    }
  }, []);

  const handleResetCareerStats = useCallback(() => {
    const resetEcon = resetEconomyState();
    setEconomy(resetEcon);
    engineRef.current?.reloadCareerStats();
  }, []);

  const handleOpenGarage = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.startTitleTheme();
    engineRef.current?.audio.playUiToggle();
    setGarageStartInWorkshop(false);
    setEconomy(loadEconomyState());
    engineRef.current?.openGarage();
    setMenuStep('garage');
  }, []);

  const handleBackToMode = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiToggle();
    setMenuStep('mode');
  }, []);

  const handleOpenTrackSelect = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiToggle();
    setSettings((prev) => {
      const validStage = getFirstSelectableStage(
        prev.selectedStage,
        prev.mode,
        hudRef.current.unlockedCampaignStage,
        hudRef.current.unlockedTakedownStage
      );
      if (validStage === prev.selectedStage) return prev;
      const next = { ...prev, selectedStage: validStage, takedownStartStage: validStage };
      engineRef.current?.updateSettings(next);
      return next;
    });
    setMenuStep('track');
  }, []);

  const handleStart = useCallback(() => {
    const curr = settingsRef.current;
    const curHud = hudRef.current;
    if (!isCarUnlocked(curr.carId, curHud.unlockedCars ?? [])) return;
    if (
      curr.mode !== 'time_attack' &&
      curr.bonusTrackId &&
      !isBonusTrackUnlocked(curr.bonusTrackId, curHud.unlockedBonusTracks ?? [])
    ) {
      return;
    }
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiStart();
    engineRef.current?.startNewGame();
  }, []);

  const handleChangeSettings = useCallback((partial: Partial<GameSettings>) => {
    if (partial.carId) {
      engineRef.current?.audio.playCarSelect(partial.carId);
    } else {
      engineRef.current?.audio.playUiToggle();
    }
    setSettings((prev) => {
      const merged = { ...prev, ...partial };
      if (partial.mode) {
        const valid = getFirstSelectableStage(
          merged.selectedStage,
          partial.mode,
          hudRef.current.unlockedCampaignStage,
          hudRef.current.unlockedTakedownStage
        );
        merged.selectedStage = valid;
        merged.takedownStartStage = valid;
        merged.bonusTrackId = null;
      }
      if (partial.selectedStage) {
        merged.takedownStartStage = partial.selectedStage;
      }
      engineRef.current?.updateSettings(merged);
      return merged;
    });
  }, []);

  const handleSelectStage = useCallback(
    (stageId: StageId) => {
      handleChangeSettings({ selectedStage: stageId, takedownStartStage: stageId, bonusTrackId: null });
    },
    [handleChangeSettings]
  );

  const handleSelectBonusTrack = useCallback(
    (bonusId: BonusTrackId) => {
      handleChangeSettings({ bonusTrackId: bonusId });
    },
    [handleChangeSettings]
  );

  const handleNextStage = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiStart();
    engineRef.current?.startNextStage();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pauseGame();
  }, []);

  const handleResume = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiToggle();
    engineRef.current?.resumeGame();
  }, []);

  const handleTitle = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiToggle();
    engineRef.current?.returnToTitle();
    setMenuStep('title');
  }, []);

  const handleReturnToTracksFromModal = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiToggle();
    engineRef.current?.returnToTitle();
    setMenuStep('track');
  }, []);

  const handleReturnToWorkshopFromModal = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.audio.playUiToggle();
    setEconomy(loadEconomyState());
    setGarageStartInWorkshop(true);
    engineRef.current?.openGarage();
    setMenuStep('garage');
  }, []);

  const handleToggleBgm = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setBgmMuted((prev) => {
      const next = !prev;
      engineRef.current?.audio.setBgmMuted(next);
      return next;
    });
  }, []);

  const handleToggleSfx = useCallback(() => {
    setSfxMuted((prev) => {
      const next = !prev;
      engineRef.current?.audio.setSfxMuted(next);
      return next;
    });
  }, []);

  const handleToggleEngineMute = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setEngineMuted((prev) => {
      const next = !prev;
      engineRef.current?.audio.setEngineMuted(next);
      return next;
    });
  }, []);

  const handleRequestLoadMp3 = useCallback(() => {
    radioFileInputRef.current?.click();
  }, []);

  const handleClearRadioList = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    engineRef.current?.audio.clearSavedRadioTracks();
  }, []);

  const handlePrevTrack = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    engineRef.current?.audio.prevRadioTrack();
  }, []);

  const handleNextTrack = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    engineRef.current?.audio.nextRadioTrack();
  }, []);

  const handleToggleCrt = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setCrtEnabled((prev) => !prev);
  }, []);

  const handleToggleTransmission = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    const nextTrans = engineRef.current?.toggleTransmission();
    if (nextTrans) {
      setSettings((prev) => ({ ...prev, transmission: nextTrans }));
    }
  }, []);

  const handleToggleAutoGas = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setAutoGas((prev) => {
      const next = !prev;
      engineRef.current?.setAutoGas(next);
      return next;
    });
  }, []);

  const handleChangeBrightness = useCallback((pct: number) => {
    engineRef.current?.audio.playUiToggle();
    setBrightnessPct(pct);
  }, []);

  const handleToggleVividColors = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setVividColors((prev) => !prev);
  }, []);

  const handleToggleVibration = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setVibrationEnabled((prev) => !prev);
  }, []);

  const handleCycleSteerSensitivity = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setSteerSensitivity((prev) => {
      const next = cycleSteerSensitivity(prev);
      engineRef.current?.setSteerSensitivity(next);
      return next;
    });
  }, []);

  const handleCycleWeatherOverride = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setWeatherOverride((prev) => {
      const next = cycleWeatherOverrideMode(prev);
      engineRef.current?.setWeatherOverride(next);
      return next;
    });
  }, []);

  const handleToggleTutorial = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setTutorialEnabled((prev) => {
      const next = !prev;
      engineRef.current?.setTutorialEnabled(next);
      return next;
    });
  }, []);

  const handleUiToggleSound = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
  }, []);

  const handleControlPress = useCallback(
    (key: 'left' | 'right' | 'accelerate' | 'brake', down: boolean) => {
      engineRef.current?.setInputKey(key, down);
      if (down) engineRef.current?.audio.unlock();
    },
    []
  );

  const handleSteerAxis = useCallback((axis: number) => {
    engineRef.current?.setSteerAxis(axis);
    if (axis !== 0) {
      engineRef.current?.audio.unlock();
    }
  }, []);

  const handleShiftTap = useCallback(() => {
    engineRef.current?.triggerManualShift();
    engineRef.current?.audio.unlock();
  }, []);

  const handleNitroTap = useCallback(() => {
    engineRef.current?.triggerNitro();
    engineRef.current?.audio.unlock();
  }, []);

  const handleJammerTap = useCallback(() => {
    engineRef.current?.triggerJammer();
    engineRef.current?.audio.unlock();
  }, []);

  const handleTopHudHeightChange = useCallback((topPx: number) => {
    const h = playfieldRef.current?.clientHeight ?? 0;
    engineRef.current?.setTopHudInset(Math.max(0, Math.round(topPx)), h);
  }, []);

  // Helper to cycle car, neon, mode options, or track via keyboard / gamepad
  const cycleCar = useCallback(
    (delta: -1 | 1) => {
      const unlockedList = ALL_CARS.filter((c) =>
        isCarUnlocked(c.id, hudRef.current.unlockedCars ?? [])
      );
      if (unlockedList.length === 0) return;
      const idx = Math.max(0, unlockedList.findIndex((c) => c.id === settingsRef.current.carId));
      const nextCar = unlockedList[(idx + delta + unlockedList.length) % unlockedList.length];
      handleChangeSettings({ carId: nextCar.id });
    },
    [handleChangeSettings]
  );

  const cycleNeon = useCallback(
    (delta: -1 | 1) => {
      const idx = Math.max(0, NEON_OPTIONS.findIndex((n) => n.id === settingsRef.current.neonColor));
      const nextNeon = NEON_OPTIONS[(idx + delta + NEON_OPTIONS.length) % NEON_OPTIONS.length];
      handleChangeSettings({ neonColor: nextNeon.id });
    },
    [handleChangeSettings]
  );

  const cycleTrack = useCallback(
    (delta: number) => {
      const curr = settingsRef.current;
      const curHud = hudRef.current;
      const unlocked = STAGE_ORDER.filter((sid) =>
        isStageUnlockedForMode(
          sid,
          curr.mode,
          curHud.unlockedCampaignStage,
          curHud.unlockedTakedownStage
        )
      );
      if (unlocked.length === 0) return;
      const idx = Math.max(0, unlocked.indexOf(curr.selectedStage));
      const nextSid = unlocked[(idx + delta + unlocked.length) % unlocked.length];
      handleSelectStage(nextSid);
    },
    [handleSelectStage]
  );

  const cycleModeSectionOption = useCallback(
    (delta: -1 | 1) => {
      const sec = modeSectionRef.current;
      const curr = settingsRef.current;
      if (sec === 0) {
        const idx = Math.max(0, GAME_MODE_OPTIONS.findIndex((m) => m.id === curr.mode));
        const nextMode = GAME_MODE_OPTIONS[(idx + delta + GAME_MODE_OPTIONS.length) % GAME_MODE_OPTIONS.length];
        handleChangeSettings({ mode: nextMode.id });
      } else if (sec === 1) {
        const idx = Math.max(
          0,
          DIFFICULTY_OPTIONS.findIndex((d) => d.id === curr.standardDifficulty)
        );
        const nextDiff =
          DIFFICULTY_OPTIONS[(idx + delta + DIFFICULTY_OPTIONS.length) % DIFFICULTY_OPTIONS.length];
        handleChangeSettings({ difficultySystem: 'standard', standardDifficulty: nextDiff.id });
      } else {
        handleChangeSettings({
          transmission: curr.transmission === 'MANUAL' ? 'AUTO' : 'MANUAL',
        });
      }
    },
    [handleChangeSettings]
  );

  // Continuous Web Gamepad API polling (GameSir Galileo / Xbox / Backbone / Standard)
  useEffect(() => {
    let rafId = 0;
    let prev: GamepadMappedControls = {
      connected: false,
      left: false,
      right: false,
      up: false,
      down: false,
      accelerate: false,
      brake: false,
      shift: false,
      nitro: false,
      pause: false,
      confirm: false,
      back: false,
    };
    let activeFlag = false;

    const poll = () => {
      const gp = pollFirstConnectedGamepad();
      const engine = engineRef.current;

      if (gp.connected !== activeFlag) {
        activeFlag = gp.connected;
        setGamepadActive(gp.connected);
        if (!gp.connected && engine) {
          if (prev.left) engine.setInputKey('left', false);
          if (prev.right) engine.setInputKey('right', false);
          if (prev.accelerate) engine.setInputKey('accelerate', false);
          if (prev.brake) engine.setInputKey('brake', false);
        }
      }

      if (gp.connected && engine) {
        const phase = engine.getPhase();
        if (gp.accelerate || gp.brake || gp.shift || gp.nitro || gp.confirm || gp.pause || gp.back) {
          if (phase === 'title' || phase === 'garage') {
            engine.audio.startTitleTheme();
          } else {
            engine.audio.unlock();
          }
        }

        if (gp.pause && !prev.pause) {
          if (phase === 'playing') engine.pauseGame();
          else if (phase === 'paused') engine.resumeGame();
        }

        if (phase === 'title' || phase === 'garage') {
          const step = menuStepRef.current;
          if (step === 'title') {
            if (gp.confirm && !prev.confirm) handlePressStartFromTitle();
          } else if (step === 'mode') {
            if (gp.up && !prev.up) {
              engine.audio.playUiToggle();
              setModeSection((s) => (s + 2) % 3);
            }
            if (gp.down && !prev.down) {
              engine.audio.playUiToggle();
              setModeSection((s) => (s + 1) % 3);
            }
            if (gp.left && !prev.left) cycleModeSectionOption(-1);
            if (gp.right && !prev.right) cycleModeSectionOption(1);
            if (gp.confirm && !prev.confirm) handleOpenGarage();
            else if (gp.back && !prev.back) handleGoToTitle();
          } else if (step === 'garage') {
            if (gp.left && !prev.left) cycleCar(-1);
            if (gp.right && !prev.right) cycleCar(1);
            if (gp.up && !prev.up) cycleNeon(-1);
            if (gp.down && !prev.down) cycleNeon(1);
            if (gp.confirm && !prev.confirm) handleOpenTrackSelect();
            else if (gp.back && !prev.back) handleBackToMode();
          } else if (step === 'track') {
            if (gp.left && !prev.left) cycleTrack(-1);
            if (gp.right && !prev.right) cycleTrack(1);
            if (gp.up && !prev.up) cycleTrack(-2);
            if (gp.down && !prev.down) cycleTrack(2);
            if (gp.confirm && !prev.confirm) handleStart();
            else if (gp.back && !prev.back) handleOpenGarage();
          }
        } else if (phase === 'stage_clear' && gp.confirm && !prev.confirm) {
          handleNextStage();
        } else if ((phase === 'gameover' || phase === 'victory') && gp.confirm && !prev.confirm) {
          handleStart();
        } else if (phase === 'paused' && gp.confirm && !prev.confirm) {
          handleResume();
        } else if (phase === 'playing') {
          if (gp.left !== prev.left) engine.setInputKey('left', gp.left);
          if (gp.right !== prev.right) engine.setInputKey('right', gp.right);
          if (gp.accelerate !== prev.accelerate) engine.setInputKey('accelerate', gp.accelerate);
          if (gp.brake !== prev.brake) engine.setInputKey('brake', gp.brake);
          if (gp.shift && !prev.shift) engine.triggerManualShift();
          if (gp.nitro && !prev.nitro) engine.triggerNitro();
        }
      }

      prev = gp;
      rafId = requestAnimationFrame(poll);
    };

    const onGamepadChange = () => {
      const gp = pollFirstConnectedGamepad();
      activeFlag = gp.connected;
      setGamepadActive(gp.connected);
    };

    window.addEventListener('gamepadconnected', onGamepadChange);
    window.addEventListener('gamepaddisconnected', onGamepadChange);
    rafId = requestAnimationFrame(poll);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('gamepadconnected', onGamepadChange);
      window.removeEventListener('gamepaddisconnected', onGamepadChange);
    };
  }, [
    cycleCar,
    cycleModeSectionOption,
    cycleNeon,
    cycleTrack,
    handleBackToMode,
    handleGoToTitle,
    handleNextStage,
    handleOpenGarage,
    handleOpenTrackSelect,
    handlePressStartFromTitle,
    handleResume,
    handleStart,
  ]);

  // Global keyboard listeners + window blur hygiene
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      const phase = engine.getPhase();

      if (e.code === 'KeyM') {
        handleToggleBgm();
        return;
      }

      if (phase === 'playing' && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        engine.pauseGame();
        return;
      }
      if (phase === 'paused' && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        engine.resumeGame();
        return;
      }

      // Pre-race 4-step menu keyboard navigation
      if (phase === 'title' || phase === 'garage') {
        const step = menuStepRef.current;
        if (step === 'title') {
          if (e.code === 'Enter' || e.code === 'Space') {
            e.preventDefault();
            handlePressStartFromTitle();
          }
          return;
        }

        if (step === 'mode') {
          if (e.code === 'ArrowUp' || e.code === 'KeyW') {
            e.preventDefault();
            engine.audio.playUiToggle();
            setModeSection((s) => (s + 2) % 3);
            return;
          }
          if (e.code === 'ArrowDown' || e.code === 'KeyS') {
            e.preventDefault();
            engine.audio.playUiToggle();
            setModeSection((s) => (s + 1) % 3);
            return;
          }
          if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
            e.preventDefault();
            cycleModeSectionOption(-1);
            return;
          }
          if (e.code === 'ArrowRight' || e.code === 'KeyD') {
            e.preventDefault();
            cycleModeSectionOption(1);
            return;
          }
          if (e.code === 'Enter') {
            const activeEl = document.activeElement as HTMLElement | null;
            if (activeEl?.dataset?.menuBack === 'true') return;
            e.preventDefault();
            handleOpenGarage();
            return;
          }
          if (e.code === 'Escape') {
            e.preventDefault();
            handleGoToTitle();
            return;
          }
          return;
        }

        if (step === 'garage') {
          if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
            e.preventDefault();
            cycleCar(-1);
            return;
          }
          if (e.code === 'ArrowRight' || e.code === 'KeyD') {
            e.preventDefault();
            cycleCar(1);
            return;
          }
          if (e.code === 'ArrowUp' || e.code === 'KeyW') {
            e.preventDefault();
            cycleNeon(-1);
            return;
          }
          if (e.code === 'ArrowDown' || e.code === 'KeyS') {
            e.preventDefault();
            cycleNeon(1);
            return;
          }
          if (e.code === 'Enter' || e.code === 'Space') {
            const activeEl = document.activeElement as HTMLElement | null;
            if (activeEl?.dataset?.menuBack === 'true') return;
            e.preventDefault();
            handleOpenTrackSelect();
            return;
          }
          if (e.code === 'Escape') {
            e.preventDefault();
            handleBackToMode();
            return;
          }
          return;
        }

        if (step === 'track') {
          if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
            e.preventDefault();
            cycleTrack(-1);
            return;
          }
          if (e.code === 'ArrowRight' || e.code === 'KeyD') {
            e.preventDefault();
            cycleTrack(1);
            return;
          }
          if (e.code === 'ArrowUp' || e.code === 'KeyW') {
            e.preventDefault();
            cycleTrack(-2);
            return;
          }
          if (e.code === 'ArrowDown' || e.code === 'KeyS') {
            e.preventDefault();
            cycleTrack(2);
            return;
          }
          if (e.code === 'Enter' || e.code === 'Space') {
            const activeEl = document.activeElement as HTMLElement | null;
            if (activeEl?.dataset?.menuBack === 'true') return;
            e.preventDefault();
            handleStart();
            return;
          }
          if (e.code === 'Escape') {
            e.preventDefault();
            handleOpenGarage();
            return;
          }
          return;
        }
      }

      if (phase === 'stage_clear' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleNextStage();
        return;
      }

      if ((phase === 'gameover' || phase === 'victory') && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleStart();
        return;
      }

      if (phase !== 'playing') return;

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        engine.setInputKey('left', true);
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        engine.setInputKey('right', true);
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        engine.setInputKey('accelerate', true);
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        engine.setInputKey('brake', true);
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        engine.triggerManualShift();
      } else if ((e.code === 'KeyN' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
        e.preventDefault();
        engine.triggerNitro();
      } else if ((e.code === 'KeyE' || e.code === 'KeyJ') && !e.repeat) {
        e.preventDefault();
        engine.triggerJammer();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') engine.setInputKey('left', false);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') engine.setInputKey('right', false);
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') engine.setInputKey('accelerate', false);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') engine.setInputKey('brake', false);
    };

    const pauseAndMuteBackground = () => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.suspendAudio();
      engine.clearHeldInputs();
      if (engine.getPhase() === 'playing') {
        engine.pauseGame();
      }
    };

    const resumeForegroundAudio = () => {
      if (document.hidden) return;
      engineRef.current?.resumeAudio();
    };

    const onBlur = () => {
      pauseAndMuteBackground();
    };

    const onPageHide = () => {
      pauseAndMuteBackground();
    };

    const onFocus = () => {
      resumeForegroundAudio();
    };

    const onVisibility = () => {
      if (document.hidden) {
        pauseAndMuteBackground();
      } else {
        resumeForegroundAudio();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    cycleCar,
    cycleModeSectionOption,
    cycleNeon,
    cycleTrack,
    handleBackToMode,
    handleGoToTitle,
    handleNextStage,
    handleOpenGarage,
    handleOpenTrackSelect,
    handlePressStartFromTitle,
    handleStart,
    handleToggleBgm,
  ]);

  const inPreRaceMenu = hud.phase === 'title' || hud.phase === 'garage';
  const inActiveRun = !inPreRaceMenu;

  useEffect(() => {
    if (!inActiveRun) {
      engineRef.current?.setTopHudInset(0, 0);
    }
  }, [inActiveRun]);

  return (
    <main
      data-orientation={isLandscape ? 'landscape' : 'portrait'}
      data-gamepad={gamepadActive ? 'active' : 'none'}
      data-menu-step={inPreRaceMenu ? menuStep : 'race'}
      onContextMenu={(e) => e.preventDefault()}
      className="flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-[#07090f] select-none"
    >
      <div
        data-phase={hud.phase}
        data-crt={crtEnabled ? 'on' : 'off'}
        data-vivid={vividColors ? 'on' : 'off'}
        data-brightness={brightnessPct}
        style={{
          filter: `brightness(${brightnessPct}%) saturate(${vividColors ? 120 : 100}%)`,
        }}
        className={
          isLandscape
            ? 'relative flex h-full w-full items-center justify-center overflow-hidden bg-[#07090f]'
            : 'relative h-[100dvh] w-full overflow-hidden bg-slate-950'
        }
      >
        {/* Left Sidebar HUD in Landscape */}
        {isLandscape && inActiveRun && (
          <LandscapeLeftHud
            hud={hud}
            autoGas={autoGas}
            gamepadActive={gamepadActive}
            onToggleTransmission={handleToggleTransmission}
            onToggleAutoGas={handleToggleAutoGas}
            onControlPress={handleControlPress}
          />
        )}

        {/* Playfield Canvas Viewport (100% full-screen fixed inset-0 w-full h-[100dvh] in Portrait) */}
        <div
          ref={playfieldRef}
          className={
            isLandscape
              ? 'relative h-full aspect-[2/3] max-w-full shrink-0 flex items-center justify-center overflow-hidden bg-black border-x border-slate-800'
              : 'fixed inset-0 w-full h-[100dvh] flex items-center justify-center overflow-hidden bg-black'
          }
        >
          <canvas
            ref={canvasRef}
            data-testid="game-canvas"
            onContextMenu={(e) => e.preventDefault()}
            className={
              isLandscape
                ? 'relative z-[1] h-full w-full touch-none select-none'
                : 'fixed inset-0 z-[1] w-full h-[100dvh] touch-none select-none'
            }
          />

          {crtEnabled && <div className="crt-scanlines pointer-events-none absolute inset-0 z-10" />}

          {/* Tela 1 (Title Attract Mode) inside viewport on Desktop & Portrait */}
          {!isShortLandscape && inPreRaceMenu && menuStep === 'title' && (
            <TitleOverlay
              highScore={hud.highScore}
              credits={economy.credits}
              scrap={economy.scrap}
              unlockedLegendaryCount={hud.unlockedCars?.length ?? 0}
              tutorialEnabled={tutorialEnabled}
              onPressStart={handlePressStartFromTitle}
              onToggleTutorial={handleToggleTutorial}
              onUiToggleSound={handleUiToggleSound}
              onResetCareerStats={handleResetCareerStats}
            />
          )}

          {/* Telas 2, 3, 4 in Portrait */}
          {!isLandscape && inPreRaceMenu && menuStep === 'mode' && (
            <ModeSetupOverlay
              settings={settings}
              bgmMuted={bgmMuted}
              sfxMuted={sfxMuted}
              crtEnabled={crtEnabled}
              autoGas={autoGas}
              brightnessPct={brightnessPct}
              vividColors={vividColors}
              vibrationEnabled={vibrationEnabled}
              steerSensitivity={steerSensitivity}
              tutorialEnabled={tutorialEnabled}
              activeSection={modeSection}
              onChangeSettings={handleChangeSettings}
              onToggleBgm={handleToggleBgm}
              onToggleSfx={handleToggleSfx}
              onToggleCrt={handleToggleCrt}
              onToggleAutoGas={handleToggleAutoGas}
              onChangeBrightness={handleChangeBrightness}
              onToggleVividColors={handleToggleVividColors}
              onToggleVibration={handleToggleVibration}
              onCycleSteerSensitivity={handleCycleSteerSensitivity}
              onToggleTutorial={handleToggleTutorial}
              onBack={handleGoToTitle}
              onNextGarage={handleOpenGarage}
            />
          )}

          {!isLandscape && inPreRaceMenu && menuStep === 'garage' && (
            <GarageOverlay
              settings={settings}
              unlockedCars={hud.unlockedCars ?? []}
              economy={economy}
              initialWorkshopOpen={garageStartInWorkshop}
              onChangeSettings={handleChangeSettings}
              onUpdateEconomy={handleUpdateEconomy}
              onUiSound={handleGarageUiSound}
              onBack={handleBackToMode}
              onNextTrackSelect={handleOpenTrackSelect}
            />
          )}

          {!isLandscape && inPreRaceMenu && menuStep === 'track' && (
            <TrackSelectOverlay
              settings={settings}
              unlockedCampaignStage={hud.unlockedCampaignStage}
              unlockedTakedownStage={hud.unlockedTakedownStage}
              unlockedBonusTracks={hud.unlockedBonusTracks ?? []}
              stageRecords={hud.stageRecords}
              tutorialEnabled={tutorialEnabled}
              onSelectStage={handleSelectStage}
              onSelectBonusTrack={handleSelectBonusTrack}
              onToggleTutorial={handleToggleTutorial}
              onUiToggleSound={handleUiToggleSound}
              onBack={handleOpenGarage}
              onStartRace={handleStart}
            />
          )}

          {inActiveRun && (
            <GameHud
              hud={hud}
              bgmMuted={bgmMuted}
              sfxMuted={sfxMuted}
              engineMuted={engineMuted}
              crtEnabled={crtEnabled}
              gamepadActive={gamepadActive}
              centerWarningsOnly={isLandscape}
              radioState={radioState}
              radioPanelOpen={hudRadioPanelOpen}
              onTopHudHeightChange={handleTopHudHeightChange}
              onRadioPanelOpenChange={setHudRadioPanelOpen}
              onToggleBgm={handleToggleBgm}
              onToggleSfx={handleToggleSfx}
              onToggleEngineMute={handleToggleEngineMute}
              onPrevTrack={handlePrevTrack}
              onNextTrack={handleNextTrack}
              onRequestLoadMp3={handleRequestLoadMp3}
              onClearRadioList={handleClearRadioList}
              onToggleCrt={handleToggleCrt}
              onToggleTransmission={handleToggleTransmission}
              onPause={handlePause}
            />
          )}

          <RadioOnAirToast
            trackTitle={radioState.currentTitle}
            trackChangeSeq={radioState.trackChangeSeq}
            bgmMuted={bgmMuted}
            hidden={hudRadioPanelOpen}
          />

        </div>

        {/* Right Sidebar HUD in Landscape */}
        {isLandscape && inActiveRun && (
          <LandscapeRightHud
            hud={hud}
            bgmMuted={bgmMuted}
            sfxMuted={sfxMuted}
            crtEnabled={crtEnabled}
            autoGas={autoGas}
            gamepadActive={gamepadActive}
            onToggleBgm={handleToggleBgm}
            onToggleSfx={handleToggleSfx}
            onToggleCrt={handleToggleCrt}
            onPause={handlePause}
            onControlPress={handleControlPress}
            onShiftTap={handleShiftTap}
            onNitroTap={handleNitroTap}
            onJammerTap={handleJammerTap}
          />
        )}

        {/* Full-Width Pre-Race Screens in Landscape */}
        {isShortLandscape && inPreRaceMenu && menuStep === 'title' && (
          <TitleOverlay
            highScore={hud.highScore}
            credits={economy.credits}
            scrap={economy.scrap}
            unlockedLegendaryCount={hud.unlockedCars?.length ?? 0}
            tutorialEnabled={tutorialEnabled}
            isLandscape
            onPressStart={handlePressStartFromTitle}
            onToggleTutorial={handleToggleTutorial}
            onUiToggleSound={handleUiToggleSound}
            onResetCareerStats={handleResetCareerStats}
          />
        )}

        {isLandscape && inPreRaceMenu && menuStep === 'mode' && (
          <ModeSetupOverlay
            settings={settings}
            bgmMuted={bgmMuted}
            sfxMuted={sfxMuted}
            crtEnabled={crtEnabled}
            autoGas={autoGas}
            brightnessPct={brightnessPct}
            vividColors={vividColors}
            vibrationEnabled={vibrationEnabled}
            steerSensitivity={steerSensitivity}
            tutorialEnabled={tutorialEnabled}
            isLandscape
            activeSection={modeSection}
            onChangeSettings={handleChangeSettings}
            onToggleBgm={handleToggleBgm}
            onToggleSfx={handleToggleSfx}
            onToggleCrt={handleToggleCrt}
            onToggleAutoGas={handleToggleAutoGas}
            onChangeBrightness={handleChangeBrightness}
            onToggleVividColors={handleToggleVividColors}
            onToggleVibration={handleToggleVibration}
            onCycleSteerSensitivity={handleCycleSteerSensitivity}
            onToggleTutorial={handleToggleTutorial}
            onBack={handleGoToTitle}
            onNextGarage={handleOpenGarage}
          />
        )}

        {isLandscape && inPreRaceMenu && menuStep === 'garage' && (
          <GarageOverlay
            settings={settings}
            unlockedCars={hud.unlockedCars ?? []}
            economy={economy}
            initialWorkshopOpen={garageStartInWorkshop}
            isLandscape
            onChangeSettings={handleChangeSettings}
            onUpdateEconomy={handleUpdateEconomy}
            onUiSound={handleGarageUiSound}
            onBack={handleBackToMode}
            onNextTrackSelect={handleOpenTrackSelect}
          />
        )}

        {isLandscape && inPreRaceMenu && menuStep === 'track' && (
          <TrackSelectOverlay
            settings={settings}
            unlockedCampaignStage={hud.unlockedCampaignStage}
            unlockedTakedownStage={hud.unlockedTakedownStage}
            unlockedBonusTracks={hud.unlockedBonusTracks ?? []}
            stageRecords={hud.stageRecords}
            tutorialEnabled={tutorialEnabled}
            isLandscape
            onSelectStage={handleSelectStage}
            onSelectBonusTrack={handleSelectBonusTrack}
            onToggleTutorial={handleToggleTutorial}
            onUiToggleSound={handleUiToggleSound}
            onBack={handleOpenGarage}
            onStartRace={handleStart}
          />
        )}

        {/* Portrait Docked Touch Deck (automatically hidden while a Gamepad is active) */}
        {!isLandscape && inActiveRun && !gamepadActive && (
          <TouchControlsDeck
            hud={hud}
            autoGas={autoGas}
            vibrationEnabled={vibrationEnabled}
            onToggleAutoGas={handleToggleAutoGas}
            onControlPress={handleControlPress}
            onSteerAxis={handleSteerAxis}
            onShiftTap={handleShiftTap}
            onNitroTap={handleNitroTap}
            onJammerTap={handleJammerTap}
          />
        )}
      </div>

      <StatusModal
        hud={hud}
        bgmMuted={bgmMuted}
        sfxMuted={sfxMuted}
        engineMuted={engineMuted}
        crtEnabled={crtEnabled}
        autoGas={autoGas}
        steerSensitivity={steerSensitivity}
        weatherOverride={weatherOverride}
        tutorialEnabled={tutorialEnabled}
        radioState={radioState}
        onToggleBgm={handleToggleBgm}
        onToggleSfx={handleToggleSfx}
        onToggleEngineMute={handleToggleEngineMute}
        onPrevTrack={handlePrevTrack}
        onNextTrack={handleNextTrack}
        onRequestLoadMp3={handleRequestLoadMp3}
        onClearRadioList={handleClearRadioList}
        onToggleCrt={handleToggleCrt}
        onToggleTransmission={handleToggleTransmission}
        onToggleAutoGas={handleToggleAutoGas}
        onCycleSteerSensitivity={handleCycleSteerSensitivity}
        onCycleWeatherOverride={handleCycleWeatherOverride}
        onToggleTutorial={handleToggleTutorial}
        onUiToggleSound={handleUiToggleSound}
        onResume={handleResume}
        onNextStage={handleNextStage}
        onRestart={handleStart}
        onOpenWorkshop={handleReturnToWorkshopFromModal}
        onTrackSelect={handleReturnToTracksFromModal}
        onTitle={handleTitle}
      />

      {/* Input persistente fora de menus condicionais para nunca perder referência no Android */}
      <input
        ref={radioFileInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.ogg,.wav"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const selected = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (selected.length > 0) {
            engineRef.current?.audio.loadLocalRadioFiles(selected);
            setHudRadioPanelOpen(false);
          }
        }}
      />
    </main>
  );
}
