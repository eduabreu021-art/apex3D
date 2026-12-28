import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  ChevronLeft,
  ChevronRight,
  Flame,
  Maximize2,
  RotateCw,
} from 'lucide-react';
import {
  GameHud,
  RadioOnAirToast,
} from './components/GameHud';
import { StatusModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { RadioStateSnapshot } from './game/audio';
import {
  CAR_PAINT_PRESETS_1993,
  getActiveCarPaintPreset,
  setCarPaintPreset,
  type CarPaintPresetId,
} from './game/carCadBuilder3d';
import {
  RoadFighterEngine,
  directEngineInput,
  getActiveRoadFighterEngine,
  registerInputResetListener,
} from './game/engine';
import { GamepadMappedControls, pollFirstConnectedGamepad } from './game/gamepad';
import { loadHighScore } from './game/physics';
import {
  SteerSensitivity,
  cycleSteerSensitivity,
  isValidSteerSensitivity,
  triggerMicroHaptic,
} from './game/touchControls';
import {
  PlayableVehicleId,
  cyclePlayableVehicleId,
  getPlayableVehicle,
  loadSavedPlayableVehicleId,
  savePlayableVehicleId,
} from './game/playableCars';
import {
  type InspectCameraPreset,
  WeatherOverrideMode,
  cycleWeatherOverrideMode,
  getActiveRioRenderer,
  isValidWeatherOverrideMode,
} from './game/renderer3d';
import { runSaveMigrationV3 } from './game/saveMigration';
import { resetCareerStats } from './game/stats';
import { RIO_SPRINT_LENGTH_KM } from './game/rioCircuit';
import { GameSettings, HudSnapshot } from './game/types';

// Execute one-time safe save migration (v3: 30 tracks) before reading persisted state
runSaveMigrationV3();

const INITIAL_VEHICLE_ID: PlayableVehicleId = loadSavedPlayableVehicleId();

function detectLandscape(): boolean {
  if (typeof window === 'undefined') return true;
  return window.innerWidth >= window.innerHeight;
}

function detectMobilePortrait(): boolean {
  if (typeof window === 'undefined') return false;
  const isPortrait = window.innerHeight > window.innerWidth;
  if (!isPortrait) return false;
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return isCoarsePointer || window.innerWidth < 768;
}

function readFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
}

const INITIAL_SETTINGS: GameSettings = {
  mode: 'arcade',
  mirrorMode: false,
  difficultySystem: 'standard',
  standardDifficulty: 'medium',
  carId: 'apex_gt96',
  vehicleId: INITIAL_VEHICLE_ID,
  neonColor: 'green',
  takedownStartStage: 1,
  selectedStage: 1,
  bonusTrackId: 'rio_de_janeiro',
  transmission: 'MANUAL',
};

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  stageId: 1,
  bonusTrackId: 'rio_de_janeiro',
  stageName: `RIO SPRINT ${RIO_SPRINT_LENGTH_KM.toFixed(1)} KM`,
  currentLap: 1,
  totalLaps: 1,
  currentLapTimeSec: 0,
  bestLapTimeSec: null,
  lastLapTimeSec: null,
  rioSectorName: 'IPANEMA · LEBLON',
  roadWidthMeters: 14,
  mode: 'arcade',
  mirrorMode: false,
  difficultySystem: 'standard',
  standardDifficulty: 'medium',
  carId: 'apex_gt96',
  neonColor: 'green',
  sectorCount: 1,
  totalDistanceKm: 0,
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
  narrowRoadActive: false,
  isRaining: false,
  stageTimeSec: 0,
  crashesInStage: 0,
  endReason: null,
  bannerText: null,
  tutorialEnabled: true,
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

interface ErgonomicTouchDeckProps {
  hud: HudSnapshot;
  vibrationEnabled: boolean;
  freeCamActive: boolean;
  freeCamSpeedMult: 1 | 3;
  onControlPress: (key: 'left' | 'right' | 'accelerate' | 'brake', down: boolean) => void;
  onSteerAxis: (axis: number) => void;
  onShiftTap: () => void;
  onNitroTap: () => void;
  onFreeCamAltitude: (dir: 'up' | 'down', down: boolean) => void;
  onToggleFreeCamSpeed: () => void;
}

const NO_NATIVE_TOUCH_STYLE = {
  touchAction: 'none' as const,
  userSelect: 'none' as const,
  WebkitUserSelect: 'none' as const,
  WebkitTouchCallout: 'none' as const,
};

function ErgonomicTouchDeck({
  hud,
  vibrationEnabled,
  freeCamActive,
  freeCamSpeedMult,
  onControlPress,
  onSteerAxis,
  onShiftTap,
  onNitroTap,
  onFreeCamAltitude,
  onToggleFreeCamSpeed,
}: ErgonomicTouchDeckProps) {
  const isPlaying = hud.phase === 'playing';
  const showManualShift = !freeCamActive && hud.transmission === 'MANUAL';
  const nosPct = Math.round(Math.max(0, Math.min(100, hud.nos)));
  const nosReady = nosPct >= 15 || hud.nosActive;

  const steerLeftBtnRef = useRef<HTMLButtonElement | null>(null);
  const steerRightBtnRef = useRef<HTMLButtonElement | null>(null);

  const [leftDown, setLeftDown] = useState(false);
  const [rightDown, setRightDown] = useState(false);
  const [gasDown, setGasDown] = useState(false);
  const [brakeDown, setBrakeDown] = useState(false);
  const [nitroDown, setNitroDown] = useState(false);
  const [shiftDown, setShiftDown] = useState(false);
  const [ascendDown, setAscendDown] = useState(false);
  const [descendDown, setDescendDown] = useState(false);
  const [tcsEnabled, setTcsEnabled] = useState(
    () => getActiveRoadFighterEngine()?.isTcsEnabled() ?? true
  );

  // Per-action pointerId tracking for true simultaneous multi-touch without drops
  const pointersRef = useRef({
    steerLeftPid: null as number | null,
    steerRightPid: null as number | null,
    gasPid: null as number | null,
    brakePid: null as number | null,
    nitroPid: null as number | null,
    shiftPid: null as number | null,
    ascendPid: null as number | null,
    descendPid: null as number | null,
  });

  const syncSteerFromPointers = useCallback(() => {
    const p = pointersRef.current;
    const leftActive = p.steerLeftPid !== null;
    const rightActive = p.steerRightPid !== null;
    directEngineInput.left = leftActive;
    directEngineInput.right = rightActive;
    const axis = (rightActive ? 1 : 0) - (leftActive ? 1 : 0);
    directEngineInput.steerAxis = axis;
    onControlPress('left', leftActive);
    onControlPress('right', rightActive);
    onSteerAxis(axis);
    setLeftDown(leftActive);
    setRightDown(rightActive);
  }, [onControlPress, onSteerAxis]);

  const releaseAllPointers = useCallback(() => {
    const p = pointersRef.current;
    p.steerLeftPid = null;
    p.steerRightPid = null;
    p.gasPid = null;
    p.brakePid = null;
    p.nitroPid = null;
    p.shiftPid = null;
    p.ascendPid = null;
    p.descendPid = null;

    directEngineInput.left = false;
    directEngineInput.right = false;
    directEngineInput.steerAxis = 0;
    directEngineInput.accelerate = false;
    directEngineInput.brake = false;

    onControlPress('left', false);
    onControlPress('right', false);
    onControlPress('accelerate', false);
    onControlPress('brake', false);
    onSteerAxis(0);
    onFreeCamAltitude('up', false);
    onFreeCamAltitude('down', false);

    setLeftDown(false);
    setRightDown(false);
    setGasDown(false);
    setBrakeDown(false);
    setNitroDown(false);
    setShiftDown(false);
    setAscendDown(false);
    setDescendDown(false);
  }, [onControlPress, onFreeCamAltitude, onSteerAxis]);

  const releaseSinglePointer = useCallback(
    (pointerId: number) => {
      const p = pointersRef.current;
      let steerChanged = false;
      if (p.steerLeftPid === pointerId) {
        p.steerLeftPid = null;
        steerChanged = true;
      }
      if (p.steerRightPid === pointerId) {
        p.steerRightPid = null;
        steerChanged = true;
      }
      if (steerChanged) {
        syncSteerFromPointers();
      }
      if (p.gasPid === pointerId) {
        p.gasPid = null;
        directEngineInput.accelerate = false;
        onControlPress('accelerate', false);
        setGasDown(false);
      }
      if (p.brakePid === pointerId) {
        p.brakePid = null;
        directEngineInput.brake = false;
        onControlPress('brake', false);
        setBrakeDown(false);
      }
      if (p.nitroPid === pointerId) {
        p.nitroPid = null;
        setNitroDown(false);
      }
      if (p.shiftPid === pointerId) {
        p.shiftPid = null;
        setShiftDown(false);
      }
      if (p.ascendPid === pointerId) {
        p.ascendPid = null;
        onFreeCamAltitude('up', false);
        setAscendDown(false);
      }
      if (p.descendPid === pointerId) {
        p.descendPid = null;
        onFreeCamAltitude('down', false);
        setDescendDown(false);
      }
    },
    [onControlPress, onFreeCamAltitude, syncSteerFromPointers]
  );

  useEffect(() => {
    if (!isPlaying) {
      releaseAllPointers();
    }
  }, [isPlaying, releaseAllPointers]);

  useEffect(() => {
    const unregisterReset = registerInputResetListener(() => {
      const p = pointersRef.current;
      p.steerLeftPid = null;
      p.steerRightPid = null;
      p.gasPid = null;
      p.brakePid = null;
      p.nitroPid = null;
      p.shiftPid = null;
      p.ascendPid = null;
      p.descendPid = null;
      setLeftDown(false);
      setRightDown(false);
      setGasDown(false);
      setBrakeDown(false);
      setNitroDown(false);
      setShiftDown(false);
      setAscendDown(false);
      setDescendDown(false);
    });

    const onGlobalPointerEnd = (ev: PointerEvent) => {
      releaseSinglePointer(ev.pointerId);
    };
    const onGlobalBlur = () => {
      releaseAllPointers();
    };

    window.addEventListener('pointerup', onGlobalPointerEnd, true);
    window.addEventListener('pointercancel', onGlobalPointerEnd, true);
    window.addEventListener('blur', onGlobalBlur);
    return () => {
      unregisterReset();
      window.removeEventListener('pointerup', onGlobalPointerEnd, true);
      window.removeEventListener('pointercancel', onGlobalPointerEnd, true);
      window.removeEventListener('blur', onGlobalBlur);
    };
  }, [releaseAllPointers, releaseSinglePointer]);

  const tryCapture = (e: ReactPointerEvent<HTMLButtonElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }
  };

  const handleSteerDown = (dir: 'left' | 'right') => (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isPlaying) return;
    e.preventDefault();
    e.stopPropagation();
    tryCapture(e);
    const p = pointersRef.current;
    if (dir === 'left') {
      p.steerLeftPid = e.pointerId;
      if (p.steerRightPid === e.pointerId) p.steerRightPid = null;
    } else {
      p.steerRightPid = e.pointerId;
      if (p.steerLeftPid === e.pointerId) p.steerLeftPid = null;
    }
    syncSteerFromPointers();
    if (vibrationEnabled) triggerMicroHaptic(true, 8);
  };

  // Smooth thumb-slide transition between Left and Right without dropping input on slight drift
  const handleSteerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const p = pointersRef.current;
    const isLeftOwner = p.steerLeftPid === e.pointerId;
    const isRightOwner = p.steerRightPid === e.pointerId;
    if (!isLeftOwner && !isRightOwner) return;
    e.preventDefault();
    const leftRect = steerLeftBtnRef.current?.getBoundingClientRect();
    const rightRect = steerRightBtnRef.current?.getBoundingClientRect();
    if (!leftRect || !rightRect) return;
    const midX = (leftRect.right + rightRect.left) * 0.5;
    if (isLeftOwner && e.clientX > midX + 6) {
      p.steerLeftPid = null;
      p.steerRightPid = e.pointerId;
      syncSteerFromPointers();
    } else if (isRightOwner && e.clientX < midX - 6) {
      p.steerRightPid = null;
      p.steerLeftPid = e.pointerId;
      syncSteerFromPointers();
    }
  };

  const handlePointerRelease = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    releaseSinglePointer(e.pointerId);
  };

  const handleGasDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isPlaying) return;
    e.preventDefault();
    e.stopPropagation();
    tryCapture(e);
    pointersRef.current.gasPid = e.pointerId;
    directEngineInput.accelerate = true;
    onControlPress('accelerate', true);
    setGasDown(true);
    if (vibrationEnabled) triggerMicroHaptic(true, 10);
  };

  const handleBrakeDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isPlaying) return;
    e.preventDefault();
    e.stopPropagation();
    tryCapture(e);
    pointersRef.current.brakePid = e.pointerId;
    directEngineInput.brake = true;
    onControlPress('brake', true);
    setBrakeDown(true);
    if (vibrationEnabled) triggerMicroHaptic(true, 10);
  };

  const handleNitroDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isPlaying) return;
    e.preventDefault();
    e.stopPropagation();
    tryCapture(e);
    pointersRef.current.nitroPid = e.pointerId;
    setNitroDown(true);
    onNitroTap();
    if (vibrationEnabled) triggerMicroHaptic(true, 14);
  };

  const handleShiftDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isPlaying) return;
    e.preventDefault();
    e.stopPropagation();
    tryCapture(e);
    pointersRef.current.shiftPid = e.pointerId;
    setShiftDown(true);
    onShiftTap();
    if (vibrationEnabled) triggerMicroHaptic(true, 10);
  };

  const handleAltitudeDown = (dir: 'up' | 'down') => (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isPlaying || !freeCamActive) return;
    e.preventDefault();
    e.stopPropagation();
    tryCapture(e);
    if (dir === 'up') {
      pointersRef.current.ascendPid = e.pointerId;
      setAscendDown(true);
    } else {
      pointersRef.current.descendPid = e.pointerId;
      setDescendDown(true);
    }
    onFreeCamAltitude(dir, true);
    if (vibrationEnabled) triggerMicroHaptic(true, 8);
  };

  const handleToggleTcs = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isPlaying) return;
    e.preventDefault();
    e.stopPropagation();
    const eng = getActiveRoadFighterEngine();
    if (eng) {
      setTcsEnabled(eng.toggleTcs());
    }
  };

  const handleSpeedTap = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isPlaying) return;
    e.preventDefault();
    e.stopPropagation();
    onToggleFreeCamSpeed();
    if (vibrationEnabled) triggerMicroHaptic(true, 8);
  };

  return (
    <div
      data-testid="touch-controls-deck"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        ...NO_NATIVE_TOUCH_STYLE,
        paddingLeft: 'max(14px, env(safe-area-inset-left))',
        paddingRight: 'max(14px, env(safe-area-inset-right))',
        paddingBottom: 'max(20px, calc(env(safe-area-inset-bottom) + 12px))',
      }}
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-[25] flex items-end justify-between ${
        isPlaying ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* BOTTOM-LEFT THUMB CLUSTER: Direction (>= 72x72 px, 14 px gap) + Free-Cam Altitude */}
      <div
        style={NO_NATIVE_TOUCH_STYLE}
        className="pointer-events-auto flex flex-col items-start gap-2.5"
      >
        {freeCamActive ? (
          <div className="flex items-center gap-[14px]">
            <button
              type="button"
              data-testid="freecam-ascend-button"
              aria-label="Subir câmera"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={handleAltitudeDown('up')}
              onPointerUp={handlePointerRelease}
              onPointerCancel={handlePointerRelease}
              onLostPointerCapture={handlePointerRelease}
              style={NO_NATIVE_TOUCH_STYLE}
              className={`flex h-[48px] w-[76px] sm:h-[50px] sm:w-[82px] items-center justify-center gap-1 rounded-xl border-2 border-emerald-400/70 bg-slate-950/75 font-arcade text-[10px] font-black uppercase tracking-wider text-emerald-200 backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 ${
                ascendDown ? 'scale-[0.94] bg-emerald-500/35 opacity-100' : 'scale-100 opacity-90'
              }`}
            >
              <ArrowUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>SUBIR</span>
            </button>
            <button
              type="button"
              data-testid="freecam-descend-button"
              aria-label="Descer câmera"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={handleAltitudeDown('down')}
              onPointerUp={handlePointerRelease}
              onPointerCancel={handlePointerRelease}
              onLostPointerCapture={handlePointerRelease}
              style={NO_NATIVE_TOUCH_STYLE}
              className={`flex h-[48px] w-[76px] sm:h-[50px] sm:w-[82px] items-center justify-center gap-1 rounded-xl border-2 border-sky-400/70 bg-slate-950/75 font-arcade text-[10px] font-black uppercase tracking-wider text-sky-200 backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 ${
                descendDown ? 'scale-[0.94] bg-sky-500/35 opacity-100' : 'scale-100 opacity-90'
              }`}
            >
              <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>DESCER</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-testid="tcs-toggle-button"
            aria-label="Alternar controle de tração"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleToggleTcs}
            style={NO_NATIVE_TOUCH_STYLE}
            className={`flex h-[28px] items-center gap-1.5 rounded-lg border px-2.5 font-arcade text-[9px] font-black uppercase tracking-widest backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 active:scale-95 ${
              tcsEnabled
                ? 'border-emerald-400/60 bg-slate-950/70 text-emerald-300 opacity-90'
                : 'border-amber-400/70 bg-amber-950/70 text-amber-200 opacity-95'
            }`}
          >
            <span>TCS</span>
            <span>{tcsEnabled ? 'ON' : 'OFF'}</span>
          </button>
        )}

        <div className="flex items-center gap-[14px]">
          <button
            ref={steerLeftBtnRef}
            type="button"
            data-testid="steer-left-zone"
            aria-label="Esquerda"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleSteerDown('left')}
            onPointerMove={handleSteerMove}
            onPointerUp={handlePointerRelease}
            onPointerCancel={handlePointerRelease}
            onLostPointerCapture={handlePointerRelease}
            style={NO_NATIVE_TOUCH_STYLE}
            className={`flex h-[76px] w-[76px] sm:h-[82px] sm:w-[82px] flex-col items-center justify-center rounded-2xl border-2 backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 ${
              leftDown
                ? 'scale-[0.94] border-sky-300 bg-sky-500/40 text-white opacity-100 shadow-[0_0_18px_rgba(56,189,248,0.45)]'
                : 'scale-100 border-white/25 bg-slate-950/70 text-slate-100 opacity-90'
            }`}
          >
            <ChevronLeft className="h-9 w-9 stroke-[2.75]" aria-hidden="true" />
            <span className="font-arcade text-[9px] font-black tracking-widest opacity-80">ESQ</span>
          </button>

          <button
            ref={steerRightBtnRef}
            type="button"
            data-testid="steer-right-zone"
            aria-label="Direita"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleSteerDown('right')}
            onPointerMove={handleSteerMove}
            onPointerUp={handlePointerRelease}
            onPointerCancel={handlePointerRelease}
            onLostPointerCapture={handlePointerRelease}
            style={NO_NATIVE_TOUCH_STYLE}
            className={`flex h-[76px] w-[76px] sm:h-[82px] sm:w-[82px] flex-col items-center justify-center rounded-2xl border-2 backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 ${
              rightDown
                ? 'scale-[0.94] border-sky-300 bg-sky-500/40 text-white opacity-100 shadow-[0_0_18px_rgba(56,189,248,0.45)]'
                : 'scale-100 border-white/25 bg-slate-950/70 text-slate-100 opacity-90'
            }`}
          >
            <ChevronRight className="h-9 w-9 stroke-[2.75]" aria-hidden="true" />
            <span className="font-arcade text-[9px] font-black tracking-widest opacity-80">DIR</span>
          </button>
        </div>
      </div>

      {/* BOTTOM-RIGHT THUMB CLUSTER: Nitro/Speed above + Brake (>= 64x64) left of Gas (>= 76x84) */}
      <div
        style={NO_NATIVE_TOUCH_STYLE}
        className="pointer-events-auto flex flex-col items-end gap-2.5"
      >
        {freeCamActive ? (
          <button
            type="button"
            data-testid="freecam-speed-touch-button"
            aria-label="Alternar velocidade da câmera livre"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleSpeedTap}
            style={NO_NATIVE_TOUCH_STYLE}
            className={`flex h-[44px] w-[160px] sm:w-[172px] items-center justify-between rounded-xl border-2 px-3 font-arcade text-[10px] font-black uppercase tracking-wider backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 active:scale-[0.94] ${
              freeCamSpeedMult === 3
                ? 'border-amber-300 bg-amber-500/35 text-amber-100 opacity-100'
                : 'border-emerald-400/65 bg-slate-950/75 text-emerald-200 opacity-90'
            }`}
          >
            <span>VELOCIDADE</span>
            <span className="rounded bg-black/45 px-2 py-0.5 text-[11px]">
              {freeCamSpeedMult}x
            </span>
          </button>
        ) : (
          <div className="flex w-[160px] sm:w-[172px] items-center gap-2">
            <button
              type="button"
              data-testid="nitro-cylinder"
              aria-label="Nitro"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={handleNitroDown}
              onPointerUp={handlePointerRelease}
              onPointerCancel={handlePointerRelease}
              onLostPointerCapture={handlePointerRelease}
              style={NO_NATIVE_TOUCH_STYLE}
              className={`relative flex h-[44px] flex-1 items-center justify-between overflow-hidden rounded-xl border-2 px-3 font-arcade text-[10px] font-black uppercase tracking-wider backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 ${
                nitroDown || hud.nosActive
                  ? 'scale-[0.94] border-cyan-200 bg-cyan-500/45 text-white opacity-100 shadow-[0_0_16px_rgba(34,211,238,0.5)]'
                  : nosReady
                    ? 'scale-100 border-cyan-400/75 bg-slate-950/75 text-cyan-200 opacity-95'
                    : 'scale-100 border-white/20 bg-slate-950/65 text-slate-400 opacity-75'
              }`}
            >
              <span
                aria-hidden="true"
                style={{ transform: `scaleX(${nosPct / 100})`, transformOrigin: 'left center' }}
                className="pointer-events-none absolute inset-0 bg-cyan-400/25 transform-gpu transition-transform duration-100"
              />
              <span className="relative z-[1] flex items-center gap-1">
                <Flame className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>NITRO</span>
              </span>
              <span className="relative z-[1] text-[10px]">{nosPct}%</span>
            </button>

            {showManualShift && (
              <button
                type="button"
                data-testid="manual-shift-button"
                aria-label="Trocar marcha"
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={handleShiftDown}
                onPointerUp={handlePointerRelease}
                onPointerCancel={handlePointerRelease}
                onLostPointerCapture={handlePointerRelease}
                style={NO_NATIVE_TOUCH_STYLE}
                className={`flex h-[44px] min-w-[54px] items-center justify-center rounded-xl border-2 px-2 font-arcade text-[10px] font-black uppercase tracking-wider backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 ${
                  shiftDown
                    ? 'scale-[0.94] border-amber-300 bg-amber-500/45 text-white opacity-100'
                    : 'scale-100 border-amber-400/70 bg-slate-950/75 text-amber-200 opacity-90'
                }`}
              >
                {hud.gear}
              </button>
            )}
          </div>
        )}

        <div className="flex items-end gap-[12px]">
          <button
            type="button"
            data-testid="brake-drift-button"
            aria-label={freeCamActive ? 'Recuar câmera' : 'Freio e ré'}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleBrakeDown}
            onPointerUp={handlePointerRelease}
            onPointerCancel={handlePointerRelease}
            onLostPointerCapture={handlePointerRelease}
            style={NO_NATIVE_TOUCH_STYLE}
            className={`flex h-[68px] w-[68px] sm:h-[74px] sm:w-[74px] flex-col items-center justify-center rounded-2xl border-2 backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 ${
              brakeDown
                ? 'scale-[0.94] border-rose-300 bg-rose-600/55 text-white opacity-100 shadow-[0_0_18px_rgba(244,63,94,0.45)]'
                : 'scale-100 border-rose-400/65 bg-slate-950/75 text-rose-200 opacity-90'
            }`}
          >
            <span className="font-arcade text-[11px] font-black uppercase tracking-wider">
              {freeCamActive ? 'TRÁS' : 'FREIO'}
            </span>
            {!freeCamActive && (
              <span className="mt-0.5 font-arcade text-[8px] font-bold tracking-widest opacity-80">
                RÉ
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="gas-pedal-button"
            aria-label={freeCamActive ? 'Avançar câmera' : 'Acelerar'}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleGasDown}
            onPointerUp={handlePointerRelease}
            onPointerCancel={handlePointerRelease}
            onLostPointerCapture={handlePointerRelease}
            style={NO_NATIVE_TOUCH_STYLE}
            className={`flex h-[88px] w-[80px] sm:h-[94px] sm:w-[86px] flex-col items-center justify-center rounded-2xl border-2 backdrop-blur-sm transform-gpu will-change-transform transition-[transform,opacity] duration-75 ${
              gasDown
                ? 'scale-[0.94] border-emerald-200 bg-emerald-500/55 text-white opacity-100 shadow-[0_0_20px_rgba(16,185,129,0.5)]'
                : 'scale-100 border-emerald-400/75 bg-slate-950/75 text-emerald-200 opacity-90'
            }`}
          >
            <span className="font-arcade text-[11px] font-black uppercase tracking-wider">
              {freeCamActive ? 'FRENTE' : 'ACEL'}
            </span>
            <span className="mt-1 h-1.5 w-8 rounded-full bg-current opacity-65" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playfieldRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RoadFighterEngine | null>(null);

  const initialPrefs = useRef<UserPreferences>(loadUserPreferences()).current;

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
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
  const [isMobilePortrait, setIsMobilePortrait] = useState<boolean>(detectMobilePortrait);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(readFullscreenActive);
  const [gamepadActive, setGamepadActive] = useState(false);
  const [freeCamActive, setFreeCamActive] = useState(false);
  const [freeCamSpeedMult, setFreeCamSpeedMult] = useState<1 | 3>(1);
  const freeCamLookDragRef = useRef<{ pointerId: number | null; lastX: number; lastY: number }>({
    pointerId: null,
    lastX: 0,
    lastY: 0,
  });
  const [inspectModeActive, setInspectModeActive] = useState(false);
  const [inspectSteerDeg, setInspectSteerDeg] = useState<-28 | 0 | 28>(0);
  const [inspectBrake, setInspectBrake] = useState(false);
  const [inspectNitro, setInspectNitro] = useState(false);
  const [inspectPreset, setInspectPreset] = useState<InspectCameraPreset>('general');
  const [inspectPaintPreset, setInspectPaintPreset] = useState<CarPaintPresetId>(() =>
    getActiveCarPaintPreset()
  );
  const inspectOrbitRef = useRef<{
    pointers: Map<number, { x: number; y: number }>;
    prevPinchDist: number | null;
  }>({
    pointers: new Map(),
    prevPinchDist: null,
  });
  const [selectedVehicleId, setSelectedVehicleId] = useState<PlayableVehicleId>(INITIAL_VEHICLE_ID);
  const selectedVehicleIdRef = useRef<PlayableVehicleId>(selectedVehicleId);
  selectedVehicleIdRef.current = selectedVehicleId;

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

  // Track responsive portrait / landscape & fullscreen transitions
  useEffect(() => {
    const updateOrientation = () => {
      setIsLandscape(detectLandscape());
      setIsMobilePortrait(detectMobilePortrait());
      setIsFullscreen(readFullscreenActive());
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    document.addEventListener('fullscreenchange', updateOrientation);
    document.addEventListener('webkitfullscreenchange', updateOrientation as EventListener);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      document.removeEventListener('fullscreenchange', updateOrientation);
      document.removeEventListener('webkitfullscreenchange', updateOrientation as EventListener);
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
    engine.updateSettings(settingsRef.current);
    engineRef.current = engine;
    engine.startLoop();

    // Support ?autostart=1 (&mode=time_attack|arcade|takedown|endless) without triggering browser autoplay warning
    const params = new URLSearchParams(window.location.search);
    let unlockOnGesture: (() => void) | null = null;
    let autostartCancelled = false;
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
      const launchAutostart = () => {
        if (autostartCancelled) return;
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
      };
      launchAutostart();
    }

    const host = playfieldRef.current;
    let observer: ResizeObserver | null = null;
    const syncHiDpiCanvasBuffer = (displayW: number, displayH: number) => {
      const safeW = Math.max(1, displayW);
      const safeH = Math.max(1, displayH);
      engine.resize(safeW, safeH);
      const isCoarsePointer =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const isMobileUa =
        typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
      const isMobileViewport =
        isCoarsePointer ||
        isMobileUa ||
        (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
        Math.min(window.innerWidth, window.innerHeight) <= 920;
      const dpr = Math.min(window.devicePixelRatio || 1, isMobileViewport ? 1.25 : 1.5);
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

    let resizeRafId = 0;
    const syncViewportNow = () => {
      const rect = host?.getBoundingClientRect();
      const w = rect && rect.width > 0 ? rect.width : window.innerWidth;
      const h = rect && rect.height > 0 ? rect.height : window.innerHeight;
      syncHiDpiCanvasBuffer(w, h);
    };
    const onViewportChange = () => {
      syncViewportNow();
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        syncViewportNow();
      });
    };

    if (host) {
      syncViewportNow();
      observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          syncHiDpiCanvasBuffer(entry.contentRect.width, entry.contentRect.height);
        }
      });
      observer.observe(host);
    }
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    document.addEventListener('fullscreenchange', onViewportChange);
    document.addEventListener('webkitfullscreenchange', onViewportChange);

    const preventTouchMenu = (ev: Event) => {
      ev.preventDefault();
    };
    canvas.addEventListener('contextmenu', preventTouchMenu);
    canvas.addEventListener('touchstart', preventTouchMenu, { passive: false });
    canvas.addEventListener('touchmove', preventTouchMenu, { passive: false });

    return () => {
      autostartCancelled = true;
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('orientationchange', onViewportChange);
      document.removeEventListener('fullscreenchange', onViewportChange);
      document.removeEventListener('webkitfullscreenchange', onViewportChange);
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

  const handleSelectVehicle = useCallback((nextVehicleId: PlayableVehicleId) => {
    savePlayableVehicleId(nextVehicleId);
    selectedVehicleIdRef.current = nextVehicleId;
    setSelectedVehicleId(nextVehicleId);
    setSettings((prev) => {
      if (prev.vehicleId === nextVehicleId) return prev;
      const next: GameSettings = { ...prev, vehicleId: nextVehicleId };
      settingsRef.current = next;
      return next;
    });
    engineRef.current?.audio.playUiToggle();
    void engineRef.current?.setPlayableVehicle(nextVehicleId);
  }, []);

  const handleRotateShowroom = useCallback((deltaRad: number) => {
    engineRef.current?.rotateShowroom(deltaRad);
  }, []);

  const handleShowroomDraggingChange = useCallback((dragging: boolean) => {
    engineRef.current?.setShowroomDragging(dragging);
  }, []);

  const handleResetCareerStats = useCallback(() => {
    resetCareerStats();
    engineRef.current?.reloadCareerStats();
  }, []);

  const handleStart = useCallback(() => {
    if (!getPlayableVehicle(selectedVehicleIdRef.current).unlocked) return;
    const engine = engineRef.current;
    if (!engine) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setFreeCamActive(false);
    freeCamLookDragRef.current.pointerId = null;
    engine.audio.playUiStart();
    engine.startNewGame();
  }, []);

  const handleNextStage = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setFreeCamActive(false);
    freeCamLookDragRef.current.pointerId = null;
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
    setFreeCamActive(false);
    freeCamLookDragRef.current.pointerId = null;
    engineRef.current?.audio.playUiToggle();
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleBgm = useCallback(() => {
    engineRef.current?.audio.playUiToggle();
    setBgmMuted((prev) => {
      const next = !prev;
      engineRef.current?.audio.setBgmMuted(next);
      return next;
    });
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    engineRef.current?.audio.playUiToggle();
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);

    try {
      if (active) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else {
        if (root.requestFullscreen) {
          await root.requestFullscreen();
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        }
        try {
          const orientation = screen.orientation as ScreenOrientation & {
            lock?: (mode: string) => Promise<void>;
          };
          if (orientation && typeof orientation.lock === 'function') {
            await orientation.lock('landscape');
          }
        } catch {
          // Ignore unsupported orientation lock (desktop browsers / iOS Safari)
        }
      }
    } catch {
      // Ignore fullscreen rejection if blocked by browser policy
    } finally {
      setIsFullscreen(readFullscreenActive());
      setIsLandscape(detectLandscape());
      setIsMobilePortrait(detectMobilePortrait());
    }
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

  const exitInspectMode = useCallback(() => {
    getActiveRioRenderer()?.setInspectMode(false);
    setInspectModeActive(false);
    setInspectSteerDeg(0);
    setInspectBrake(false);
    setInspectNitro(false);
    setInspectPreset('general');
    inspectOrbitRef.current.pointers.clear();
    inspectOrbitRef.current.prevPinchDist = null;
  }, []);

  const handleToggleInspectMode = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || eng.getPhase() !== 'playing') return;
    if (inspectModeActive) {
      exitInspectMode();
      return;
    }
    if (eng.isFreeCamActive()) {
      const stillFree = eng.toggleFreeCam();
      setFreeCamActive(stillFree);
      freeCamLookDragRef.current.pointerId = null;
    }
    const renderer = getActiveRioRenderer();
    if (!renderer) return;
    renderer.setInspectMode(true);
    setInspectModeActive(true);
    setInspectSteerDeg(0);
    setInspectBrake(false);
    setInspectNitro(false);
    setInspectPreset('general');
  }, [exitInspectMode, inspectModeActive]);

  const handleInspectSteer = useCallback((deg: -28 | 0 | 28) => {
    const rad = deg === -28 ? 0.4887 : deg === 28 ? -0.4887 : 0;
    setInspectSteerDeg(deg);
    getActiveRioRenderer()?.setInspectAuditOverrides({ steerRad: rad });
  }, []);

  const handleInspectToggleBrake = useCallback(() => {
    setInspectBrake((prev) => {
      const next = !prev;
      getActiveRioRenderer()?.setInspectAuditOverrides({ brake: next });
      return next;
    });
  }, []);

  const handleInspectToggleNitro = useCallback(() => {
    setInspectNitro((prev) => {
      const next = !prev;
      getActiveRioRenderer()?.setInspectAuditOverrides({ nitro: next });
      return next;
    });
  }, []);

  const handleInspectPreset = useCallback((preset: InspectCameraPreset) => {
    setInspectPreset(preset);
    getActiveRioRenderer()?.setInspectPreset(preset);
  }, []);

  const handleInspectZoomStep = useCallback((deltaM: number) => {
    getActiveRioRenderer()?.zoomInspectCamera(deltaM);
  }, []);

  const handleSelectCarPaintPreset = useCallback((presetId: CarPaintPresetId) => {
    setInspectPaintPreset(presetId);
    setCarPaintPreset(presetId);
    engineRef.current?.audio.playUiToggle();
  }, []);

  const handleInspectSurfaceDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const renderer = getActiveRioRenderer();
    if (!renderer || !renderer.isInspectModeActive()) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
    const orb = inspectOrbitRef.current;
    orb.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (orb.pointers.size === 2) {
      const pts = Array.from(orb.pointers.values());
      orb.prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  }, []);

  const handleInspectSurfaceMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const orb = inspectOrbitRef.current;
    const prevPos = orb.pointers.get(e.pointerId);
    if (!prevPos) return;
    e.preventDefault();
    const renderer = getActiveRioRenderer();
    if (!renderer || !renderer.isInspectModeActive()) return;

    if (orb.pointers.size === 1) {
      const dx = e.clientX - prevPos.x;
      const dy = e.clientY - prevPos.y;
      prevPos.x = e.clientX;
      prevPos.y = e.clientY;
      renderer.orbitInspectCamera(-dx * 0.007, dy * 0.005);
    } else if (orb.pointers.size >= 2) {
      prevPos.x = e.clientX;
      prevPos.y = e.clientY;
      const pts = Array.from(orb.pointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (orb.prevPinchDist !== null) {
        renderer.zoomInspectCamera(-(dist - orb.prevPinchDist) * 0.018);
      }
      orb.prevPinchDist = dist;
    }
  }, []);

  const handleInspectSurfaceEnd = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const orb = inspectOrbitRef.current;
    orb.pointers.delete(e.pointerId);
    if (orb.pointers.size < 2) {
      orb.prevPinchDist = null;
    }
  }, []);

  const handleInspectSurfaceWheel = useCallback((e: ReactWheelEvent<HTMLDivElement>) => {
    const renderer = getActiveRioRenderer();
    if (!renderer || !renderer.isInspectModeActive()) return;
    e.preventDefault();
    renderer.zoomInspectCamera(e.deltaY * 0.004);
  }, []);

  const handleToggleFreeCam = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || eng.getPhase() !== 'playing') return;
    if (inspectModeActive) {
      exitInspectMode();
    }
    const next = eng.toggleFreeCam();
    setFreeCamActive(next);
    freeCamLookDragRef.current.pointerId = null;
  }, [exitInspectMode, inspectModeActive]);

  const handleToggleFreeCamSpeed = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const next = eng.toggleFreeCamSpeedMult();
    setFreeCamSpeedMult(next);
  }, []);

  const handleFreeCamAltitude = useCallback((dir: 'up' | 'down', down: boolean) => {
    engineRef.current?.setFreeCamAltitudeInput(dir, down);
  }, []);

  const handleLookSurfaceDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!engineRef.current?.isFreeCamActive()) return;
    if (freeCamLookDragRef.current.pointerId !== null) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
    freeCamLookDragRef.current.pointerId = e.pointerId;
    freeCamLookDragRef.current.lastX = e.clientX;
    freeCamLookDragRef.current.lastY = e.clientY;
  }, []);

  const handleLookSurfaceMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = freeCamLookDragRef.current;
    if (drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - drag.lastX;
    const dy = e.clientY - drag.lastY;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    engineRef.current?.rotateFreeCamera(-dx * 0.0052, -dy * 0.0046);
  }, []);

  const handleLookSurfaceEnd = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = freeCamLookDragRef.current;
    if (drag.pointerId !== e.pointerId) return;
    drag.pointerId = null;
  }, []);

  const handleTopHudHeightChange = useCallback((topPx: number) => {
    const h = playfieldRef.current?.clientHeight ?? 0;
    engineRef.current?.setTopHudInset(Math.max(0, Math.round(topPx)), h);
  }, []);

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
          if (gp.left && !prev.left) {
            handleSelectVehicle(cyclePlayableVehicleId(selectedVehicleIdRef.current, -1));
          }
          if (gp.right && !prev.right) {
            handleSelectVehicle(cyclePlayableVehicleId(selectedVehicleIdRef.current, 1));
          }
          if (gp.confirm && !prev.confirm) handleStart();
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
  }, [handleNextStage, handleResume, handleSelectVehicle, handleStart]);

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

      // 3D Showroom pre-race keyboard navigation
      if (phase === 'title' || phase === 'garage') {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          e.preventDefault();
          handleSelectVehicle(cyclePlayableVehicleId(selectedVehicleIdRef.current, -1));
          return;
        }
        if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          e.preventDefault();
          handleSelectVehicle(cyclePlayableVehicleId(selectedVehicleIdRef.current, 1));
          return;
        }
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStart();
        }
        return;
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

      if (e.code === 'KeyC' && !e.repeat) {
        e.preventDefault();
        handleToggleFreeCam();
        return;
      }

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
      } else if (engine.isFreeCamActive() && e.code === 'KeyE') {
        e.preventDefault();
        engine.setFreeCamAltitudeInput('up', true);
      } else if (engine.isFreeCamActive() && e.code === 'KeyQ') {
        e.preventDefault();
        engine.setFreeCamAltitudeInput('down', true);
      } else if (
        engine.isFreeCamActive() &&
        (e.code === 'KeyV' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') &&
        !e.repeat
      ) {
        e.preventDefault();
        handleToggleFreeCamSpeed();
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (!engine.isFreeCamActive()) {
          engine.triggerManualShift();
        }
      } else if ((e.code === 'KeyN' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
        e.preventDefault();
        engine.triggerNitro();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') engine.setInputKey('left', false);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') engine.setInputKey('right', false);
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') engine.setInputKey('accelerate', false);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') engine.setInputKey('brake', false);
      else if (e.code === 'KeyE') engine.setFreeCamAltitudeInput('up', false);
      else if (e.code === 'KeyQ') engine.setFreeCamAltitudeInput('down', false);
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
    handleNextStage,
    handleSelectVehicle,
    handleStart,
    handleToggleBgm,
    handleToggleFreeCam,
    handleToggleFreeCamSpeed,
  ]);

  const inPreRaceMenu = hud.phase === 'title' || hud.phase === 'garage';
  const inActiveRun = !inPreRaceMenu;

  useEffect(() => {
    if (!inActiveRun) {
      engineRef.current?.setTopHudInset(0, 0);
    }
    if (hud.phase !== 'playing' && hud.phase !== 'paused') {
      setFreeCamActive(false);
      freeCamLookDragRef.current.pointerId = null;
    }
    if (hud.phase !== 'playing' && inspectModeActive) {
      exitInspectMode();
    }
  }, [exitInspectMode, hud.phase, inActiveRun, inspectModeActive]);

  return (
    <main
      data-orientation={isLandscape ? 'landscape' : 'portrait'}
      data-gamepad={gamepadActive ? 'active' : 'none'}
      data-menu-step={inPreRaceMenu ? 'title' : 'race'}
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
        className="relative h-[100dvh] w-full overflow-hidden bg-slate-950"
      >
        {/* Full-Screen Landscape Playfield Canvas Viewport */}
        <div
          ref={playfieldRef}
          className="fixed inset-0 w-full h-[100dvh] flex items-center justify-center overflow-hidden bg-black"
        >
          <canvas
            ref={canvasRef}
            data-testid="game-canvas"
            onContextMenu={(e) => e.preventDefault()}
            className="fixed inset-0 z-[1] w-full h-[100dvh] touch-none select-none"
          />

          {crtEnabled && <div className="crt-scanlines pointer-events-none absolute inset-0 z-10" />}

          {/* Tela 1: Exclusive 3D Garage Showroom Menu (Landscape) */}
          {inPreRaceMenu && (
            <TitleOverlay
              highScore={hud.highScore}
              tutorialEnabled={tutorialEnabled}
              isLandscape={isLandscape}
              bgmMuted={bgmMuted}
              isFullscreen={isFullscreen}
              selectedVehicleId={selectedVehicleId}
              onSelectVehicle={handleSelectVehicle}
              onQuickRace={handleStart}
              onPressStart={handleStart}
              onToggleBgm={handleToggleBgm}
              onToggleFullscreen={handleToggleFullscreen}
              onToggleTutorial={handleToggleTutorial}
              onUiToggleSound={handleUiToggleSound}
              onResetCareerStats={handleResetCareerStats}
              onRotateShowroom={handleRotateShowroom}
              onShowroomDraggingChange={handleShowroomDraggingChange}
            />
          )}

          {/* Compact Landscape Top HUD */}
          {inActiveRun && (
            <GameHud
              hud={hud}
              bgmMuted={bgmMuted}
              sfxMuted={sfxMuted}
              engineMuted={engineMuted}
              crtEnabled={crtEnabled}
              gamepadActive={gamepadActive}
              isFullscreen={isFullscreen}
              centerWarningsOnly={false}
              radioState={radioState}
              radioPanelOpen={hudRadioPanelOpen}
              onTopHudHeightChange={handleTopHudHeightChange}
              onRadioPanelOpenChange={setHudRadioPanelOpen}
              onToggleBgm={handleToggleBgm}
              onToggleSfx={handleToggleSfx}
              onToggleEngineMute={handleToggleEngineMute}
              onToggleFullscreen={handleToggleFullscreen}
              onPrevTrack={handlePrevTrack}
              onNextTrack={handleNextTrack}
              onRequestLoadMp3={handleRequestLoadMp3}
              onClearRadioList={handleClearRadioList}
              onToggleCrt={handleToggleCrt}
              onToggleTransmission={handleToggleTransmission}
              onPause={handlePause}
            />
          )}

          {hud.phase === 'playing' && hud.progress >= 0.9995 && hud.bannerText && (
            <div
              data-testid="sprint-finish-banner"
              className="pointer-events-none fixed top-[52px] left-1/2 -translate-x-1/2 z-[32] rounded-lg border border-emerald-400/55 bg-[#0B0F14]/92 px-4 py-1.5 shadow-md"
            >
              <span className="font-arcade text-xs font-black uppercase tracking-widest text-emerald-300 tabular-nums">
                {hud.bannerText}
              </span>
            </div>
          )}

          {/* Center-Screen Look Drag Surface (active only in Free Inspection Camera mode) */}
          {hud.phase === 'playing' && freeCamActive && (
            <div
              data-testid="freecam-look-surface"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={handleLookSurfaceDown}
              onPointerMove={handleLookSurfaceMove}
              onPointerUp={handleLookSurfaceEnd}
              onPointerCancel={handleLookSurfaceEnd}
              onLostPointerCapture={handleLookSurfaceEnd}
              style={NO_NATIVE_TOUCH_STYLE}
              className="fixed inset-0 z-[15] cursor-grab active:cursor-grabbing"
            />
          )}

          {/* 360° Orbital Car Inspection Drag & Zoom Surface */}
          {hud.phase === 'playing' && inspectModeActive && (
            <div
              data-testid="inspect-orbit-surface"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={handleInspectSurfaceDown}
              onPointerMove={handleInspectSurfaceMove}
              onPointerUp={handleInspectSurfaceEnd}
              onPointerCancel={handleInspectSurfaceEnd}
              onLostPointerCapture={handleInspectSurfaceEnd}
              onWheel={handleInspectSurfaceWheel}
              style={NO_NATIVE_TOUCH_STYLE}
              className="fixed inset-0 z-[15] cursor-grab active:cursor-grabbing"
            />
          )}

          {/* Discreet Top-Right Free Inspection Camera & 360° Orbital Controls */}
          {hud.phase === 'playing' && (
            <div
              style={{
                ...NO_NATIVE_TOUCH_STYLE,
                right: 'max(10px, env(safe-area-inset-right))',
              }}
              className="fixed top-[46px] z-[35] flex items-center gap-1.5"
            >
              {freeCamActive && (
                <button
                  type="button"
                  data-testid="freecam-speed-button"
                  onClick={handleToggleFreeCamSpeed}
                  style={NO_NATIVE_TOUCH_STYLE}
                  className={`cursor-pointer flex h-[28px] items-center rounded-md border px-2 font-arcade text-[10px] font-black uppercase tracking-wider backdrop-blur-sm transform-gpu transition-[transform,opacity] duration-75 active:scale-95 ${
                    freeCamSpeedMult === 3
                      ? 'border-amber-300 bg-amber-500/35 text-amber-100'
                      : 'border-emerald-400/70 bg-slate-950/75 text-emerald-200'
                  }`}
                >
                  {freeCamSpeedMult}x
                </button>
              )}
              <button
                type="button"
                data-testid="inspect-toggle-button"
                onClick={handleToggleInspectMode}
                style={NO_NATIVE_TOUCH_STYLE}
                className={`cursor-pointer flex h-[28px] items-center gap-1 rounded-md border px-2.5 font-arcade text-[10px] font-black uppercase tracking-wider backdrop-blur-sm transform-gpu transition-[transform,opacity] duration-75 active:scale-95 ${
                  inspectModeActive
                    ? 'border-cyan-300 bg-cyan-600/85 text-white shadow-[0_0_12px_rgba(34,211,238,0.45)]'
                    : 'border-white/25 bg-slate-950/70 text-slate-200 opacity-85 hover:opacity-100'
                }`}
              >
                <RotateCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{inspectModeActive ? 'SAIR 360°' : '360°'}</span>
              </button>
              <button
                type="button"
                data-testid="freecam-toggle-button"
                onClick={handleToggleFreeCam}
                style={NO_NATIVE_TOUCH_STYLE}
                className={`cursor-pointer flex h-[28px] items-center gap-1.5 rounded-md border px-2.5 font-arcade text-[10px] font-black uppercase tracking-wider backdrop-blur-sm transform-gpu transition-[transform,opacity] duration-75 active:scale-95 ${
                  freeCamActive
                    ? 'border-emerald-300 bg-emerald-600/80 text-white shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                    : 'border-white/25 bg-slate-950/70 text-slate-200 opacity-85 hover:opacity-100'
                }`}
              >
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{freeCamActive ? 'SAIR CAM' : 'CAM LIVRE'}</span>
              </button>
            </div>
          )}

          {/* Compact Bottom Audit Controls for 360° Inspection Mode */}
          {hud.phase === 'playing' && inspectModeActive && (
            <div
              data-testid="inspect-audit-bar"
              style={NO_NATIVE_TOUCH_STYLE}
              className="pointer-events-auto fixed bottom-2 left-1/2 -translate-x-1/2 z-[36] flex w-max max-w-[96vw] flex-wrap items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-[#0B0F14]/92 px-2.5 py-1 shadow-lg backdrop-blur-sm"
            >
              <div className="flex items-center gap-1">
                <span className="font-arcade text-[8.5px] font-bold uppercase tracking-wider text-slate-400">
                  RODA
                </span>
                {([-28, 0, 28] as const).map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    data-testid={`inspect-steer-${deg}`}
                    onClick={() => handleInspectSteer(deg)}
                    className={`cursor-pointer rounded border px-2 py-1 font-arcade text-[9.5px] font-bold tracking-wider transition-colors active:scale-95 ${
                      inspectSteerDeg === deg
                        ? 'border-cyan-300 bg-cyan-500/35 text-white'
                        : 'border-white/15 bg-slate-900/85 text-slate-300 hover:text-white'
                    }`}
                  >
                    {deg === -28 ? 'ESQ -28°' : deg === 28 ? 'DIR +28°' : 'RETA 0°'}
                  </button>
                ))}
              </div>

              <span aria-hidden="true" className="hidden sm:inline-block h-4 w-px bg-white/15" />

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="inspect-brake-toggle"
                  onClick={handleInspectToggleBrake}
                  aria-pressed={inspectBrake}
                  className={`cursor-pointer rounded border px-2 py-1 font-arcade text-[9.5px] font-bold tracking-wider transition-colors active:scale-95 ${
                    inspectBrake
                      ? 'border-rose-400 bg-rose-600/55 text-white'
                      : 'border-white/15 bg-slate-900/85 text-slate-300 hover:text-white'
                  }`}
                >
                  FREIO
                </button>
                <button
                  type="button"
                  data-testid="inspect-nitro-toggle"
                  onClick={handleInspectToggleNitro}
                  aria-pressed={inspectNitro}
                  className={`cursor-pointer rounded border px-2 py-1 font-arcade text-[9.5px] font-bold tracking-wider transition-colors active:scale-95 ${
                    inspectNitro
                      ? 'border-cyan-300 bg-cyan-500/50 text-white'
                      : 'border-white/15 bg-slate-900/85 text-slate-300 hover:text-white'
                  }`}
                >
                  NITRO
                </button>
              </div>

              <span aria-hidden="true" className="hidden sm:inline-block h-4 w-px bg-white/15" />

              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'wheel', label: 'RODA' },
                    { id: 'rear', label: 'TRASEIRA' },
                    { id: 'general', label: 'GERAL' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`inspect-preset-${p.id}`}
                    onClick={() => handleInspectPreset(p.id)}
                    className={`cursor-pointer rounded border px-2 py-1 font-arcade text-[9.5px] font-bold tracking-wider transition-colors active:scale-95 ${
                      inspectPreset === p.id
                        ? 'border-amber-300 bg-amber-500/35 text-amber-100'
                        : 'border-white/15 bg-slate-900/85 text-slate-300 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <span aria-hidden="true" className="hidden sm:inline-block h-4 w-px bg-white/15" />

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="inspect-zoom-out"
                  onClick={() => handleInspectZoomStep(0.7)}
                  className="cursor-pointer rounded border border-white/15 bg-slate-900/85 px-2 py-1 font-arcade text-[9.5px] font-bold text-slate-300 hover:text-white active:scale-95"
                >
                  ZOOM -
                </button>
                <button
                  type="button"
                  data-testid="inspect-zoom-in"
                  onClick={() => handleInspectZoomStep(-0.7)}
                  className="cursor-pointer rounded border border-white/15 bg-slate-900/85 px-2 py-1 font-arcade text-[9.5px] font-bold text-slate-300 hover:text-white active:scale-95"
                >
                  ZOOM +
                </button>
              </div>

              <span aria-hidden="true" className="hidden sm:inline-block h-4 w-px bg-white/15" />

              <div className="flex items-center gap-1.5" data-testid="inspect-paint-selector">
                {CAR_PAINT_PRESETS_1993.map((preset) => {
                  const isActive = inspectPaintPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`inspect-paint-${preset.id}`}
                      title={preset.label}
                      aria-label={`Cor ${preset.label}`}
                      aria-pressed={isActive}
                      onClick={() => handleSelectCarPaintPreset(preset.id)}
                      style={{
                        background: preset.lowerSwatchHex
                          ? `linear-gradient(155deg, ${preset.swatchHex} 62%, ${preset.lowerSwatchHex} 62%)`
                          : preset.swatchHex,
                      }}
                      className={`cursor-pointer h-6 w-6 rounded-full border transition-transform active:scale-90 ${
                        isActive
                          ? 'scale-105 border-white ring-2 ring-cyan-300/85 shadow-[0_0_8px_rgba(255,255,255,0.45)]'
                          : 'border-white/35 opacity-85 hover:opacity-100 hover:border-white/75'
                      }`}
                    />
                  );
                })}
                <span className="hidden md:inline-block pl-0.5 font-arcade text-[8.5px] font-bold uppercase tracking-wider text-slate-200 whitespace-nowrap">
                  {CAR_PAINT_PRESETS_1993.find((p) => p.id === inspectPaintPreset)?.label ?? 'Vermelho Colorado'}
                </span>
              </div>
            </div>
          )}

          <RadioOnAirToast
            trackTitle={radioState.currentTitle}
            trackChangeSeq={radioState.trackChangeSeq}
            bgmMuted={bgmMuted}
            hidden={hudRadioPanelOpen}
          />
        </div>

        {/* Ergonomic Landscape Bottom Touch Deck (kept active in Free Cam; hidden during 360° Inspect Mode) */}
        {inActiveRun && !inspectModeActive && (!gamepadActive || freeCamActive) && (
          <ErgonomicTouchDeck
            hud={hud}
            vibrationEnabled={vibrationEnabled}
            freeCamActive={freeCamActive}
            freeCamSpeedMult={freeCamSpeedMult}
            onControlPress={handleControlPress}
            onSteerAxis={handleSteerAxis}
            onShiftTap={handleShiftTap}
            onNitroTap={handleNitroTap}
            onFreeCamAltitude={handleFreeCamAltitude}
            onToggleFreeCamSpeed={handleToggleFreeCamSpeed}
          />
        )}

        {/* Mobile Portrait-Only Rotate Prompt (never blocks desktop or landscape) */}
        {isMobilePortrait && (
          <div
            data-testid="rotate-portrait-overlay"
            className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-[#06090f]/95 px-6 text-center backdrop-blur-md"
          >
            <div className="flex max-w-[300px] flex-col items-center rounded-lg border-2 border-slate-950 bg-[#0b1019] px-5 py-6 shadow-[4px_4px_0_#020617]">
              <div className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-emerald-400/70 bg-emerald-500/15 text-emerald-300">
                <RotateCw className="h-7 w-7 animate-pulse" aria-hidden="true" />
              </div>
              <h2 className="mt-4 font-motorsport-title text-lg font-black uppercase tracking-wider text-[#F5F7FA]">
                Gire o celular para jogar
              </h2>
              <p className="mt-1.5 font-arcade text-[11px] font-semibold leading-relaxed text-slate-300">
                Coloque o aparelho na horizontal (tela deitada) para a melhor experiência 3D.
              </p>
              <button
                type="button"
                onClick={handleToggleFullscreen}
                className="cursor-pointer mt-4 inline-flex items-center gap-2 rounded-md border-2 border-slate-950 bg-[#008B5E] px-4 py-2 font-arcade text-[11px] font-black uppercase tracking-[0.14em] text-white shadow-[3px_3px_0_#020617] active:translate-y-[1px]"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>TELA CHEIA / DEITAR</span>
              </button>
            </div>
          </div>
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
