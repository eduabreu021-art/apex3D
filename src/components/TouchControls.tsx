import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  directEngineInput,
  getActiveRoadFighterEngine,
  registerInputResetListener,
  resetInputs,
} from '../game/engine';
import { isPlayerWallRecoveryActive } from '../game/physics';
import {
  computeDigitalSlideSteer,
  triggerMicroHaptic,
} from '../game/touchControls';
import { HudSnapshot } from '../game/types';

export interface TouchControlsDeckProps {
  hud: HudSnapshot;
  autoGas: boolean;
  vibrationEnabled?: boolean;
  onToggleAutoGas?: () => void;
  onControlPress: (key: 'left' | 'right' | 'accelerate' | 'brake', down: boolean) => void;
  onSteerAxis?: (axis: number) => void;
  onShiftTap: () => void;
  onNitroTap: () => void;
  onJammerTap?: () => void;
}

const CONTROL_TOUCH_STYLE: React.CSSProperties & { WebkitTouchCallout?: string } = {
  touchAction: 'none',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
};

const GLASS_CARBON_SURFACE_STYLE: React.CSSProperties & { WebkitTouchCallout?: string } = {
  ...CONTROL_TOUCH_STYLE,
  backgroundImage:
    'radial-gradient(circle at 50% 0%, rgba(148,163,184,0.12) 0%, transparent 70%), repeating-linear-gradient(135deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 2px, transparent 2px, transparent 5px)',
};

type ExtendedHudSnapshot = HudSnapshot & {
  tcsEnabled?: boolean;
  driveMode?: 'DRIVE' | 'SPORT';
};

const RPM_SEGMENT_COUNT = 12;
const INPUT_BUFFER_WINDOW_MS = 150;
const NITRO_MIN_CHARGE = 25;
const NO_POINTER_ID = -1;

interface TouchRuntimeState {
  steerLeftPointerId: number;
  steerRightPointerId: number;
  brakePointerId: number;
  acceleratePointerId: number;
  nitroPointerId: number;
  shiftPointerId: number;
  jammerPointerId: number;
  tcsPointerId: number;
  lastSteerDir: -1 | 0 | 1;
  nitroBufferedAtMs: number;
  jammerBufferedAtMs: number;
  bufferRafId: number;
}

function safeSetPointerCapture(el: Element, pointerId: number): void {
  try {
    if (typeof el.setPointerCapture === 'function') {
      el.setPointerCapture(pointerId);
    }
  } catch {
    // Ignore synthetic events where pointer capture is unavailable
  }
}

function isPointerCaptured(el: Element, pointerId: number): boolean {
  try {
    return typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pointerId);
  } catch {
    return false;
  }
}

function safeReleasePointerCapture(el: Element, pointerId: number): void {
  try {
    if (typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore capture release errors
  }
}

function canExecuteNitroNow(
  engine: ReturnType<typeof getActiveRoadFighterEngine>,
  currentHud: HudSnapshot
): boolean {
  if (isPlayerWallRecoveryActive()) return false;
  if (currentHud.nosActive || currentHud.nos < NITRO_MIN_CHARGE) return false;
  if (engine) {
    return engine.canAcceptGameplayTap();
  }
  return true;
}

function canExecuteJammerNow(
  engine: ReturnType<typeof getActiveRoadFighterEngine>,
  currentHud: HudSnapshot
): boolean {
  if (isPlayerWallRecoveryActive()) return false;
  const jammerReady = currentHud.jammerReady ?? true;
  if (!jammerReady || currentHud.jammerActive) return false;
  if (engine) {
    return engine.canAcceptGameplayTap();
  }
  return true;
}

export const TouchControlsDeck: React.FC<TouchControlsDeckProps> = (props) => {
  const { hud, autoGas, vibrationEnabled = true, onJammerTap } = props;
  const extHud = hud as ExtendedHudSnapshot;

  // Always-fresh refs so handlers and rAF buffer flusher never capture stale closures
  const propsRef = useRef<TouchControlsDeckProps>(props);
  propsRef.current = props;
  const hudRef = useRef<HudSnapshot>(hud);
  hudRef.current = hud;

  const deckRef = useRef<HTMLDivElement | null>(null);
  const steerPadRef = useRef<HTMLDivElement | null>(null);

  // Fixed numeric slots per control + single timestamp per buffered action (zero per-frame allocations)
  const runtimeRef = useRef<TouchRuntimeState>({
    steerLeftPointerId: NO_POINTER_ID,
    steerRightPointerId: NO_POINTER_ID,
    brakePointerId: NO_POINTER_ID,
    acceleratePointerId: NO_POINTER_ID,
    nitroPointerId: NO_POINTER_ID,
    shiftPointerId: NO_POINTER_ID,
    jammerPointerId: NO_POINTER_ID,
    tcsPointerId: NO_POINTER_ID,
    lastSteerDir: 0,
    nitroBufferedAtMs: 0,
    jammerBufferedAtMs: 0,
    bufferRafId: 0,
  });

  // Visual highlight state ONLY — never gates or delays direct engine input mutations
  const [steerDir, setSteerDir] = useState<-1 | 0 | 1>(0);
  const [brakeActive, setBrakeActive] = useState(false);
  const [gasActive, setGasActive] = useState(false);
  const [nitroPressed, setNitroPressed] = useState(false);
  const [shiftPressed, setShiftPressed] = useState(false);
  const [jammerPressed, setJammerPressed] = useState(false);
  const [tcsPressed, setTcsPressed] = useState(false);
  const [localTcsEnabled, setLocalTcsEnabled] = useState<boolean>(extHud.tcsEnabled ?? true);

  useEffect(() => {
    if (typeof extHud.tcsEnabled === 'boolean') {
      setLocalTcsEnabled(extHud.tcsEnabled);
    }
  }, [extHud.tcsEnabled]);

  const syncSteerToEngine = useCallback((dir: -1 | 0 | 1, unlockAudio: boolean) => {
    const engine = getActiveRoadFighterEngine();
    if (engine) {
      engine.input.left = dir < 0;
      engine.input.right = dir > 0;
      engine.input.steerAxis = dir;
      if (unlockAudio && dir !== 0) {
        engine.audio.unlock();
      }
    } else {
      directEngineInput.left = dir < 0;
      directEngineInput.right = dir > 0;
      directEngineInput.steerAxis = dir;
      if (propsRef.current.onSteerAxis) {
        propsRef.current.onSteerAxis(dir);
      } else {
        propsRef.current.onControlPress('left', dir < 0);
        propsRef.current.onControlPress('right', dir > 0);
      }
    }
    const rt = runtimeRef.current;
    if (rt.lastSteerDir !== dir) {
      rt.lastSteerDir = dir;
      setSteerDir(dir);
    }
  }, []);

  const syncHoldToEngine = useCallback(
    (action: 'brake' | 'accelerate', pressed: boolean) => {
      const engine = getActiveRoadFighterEngine();
      if (engine) {
        engine.input[action] = pressed;
        if (pressed) {
          engine.audio.unlock();
        }
      } else {
        directEngineInput[action] = pressed;
        propsRef.current.onControlPress(action, pressed);
      }
    },
    []
  );

  const executeNitroImmediate = useCallback(() => {
    const engine = getActiveRoadFighterEngine();
    if (engine) {
      engine.audio.unlock();
      engine.input.nosJustPressed = true;
    } else {
      propsRef.current.onNitroTap();
    }
    triggerMicroHaptic(propsRef.current.vibrationEnabled ?? true, 8);
  }, []);

  const executeJammerImmediate = useCallback(() => {
    const engine = getActiveRoadFighterEngine();
    if (engine) {
      engine.audio.unlock();
      engine.triggerJammer();
    } else {
      propsRef.current.onJammerTap?.();
    }
    triggerMicroHaptic(propsRef.current.vibrationEnabled ?? true, 8);
  }, []);

  const cancelBufferLoop = useCallback(() => {
    const rt = runtimeRef.current;
    if (rt.bufferRafId !== 0) {
      cancelAnimationFrame(rt.bufferRafId);
      rt.bufferRafId = 0;
    }
  }, []);

  const flushBufferedActions = useCallback((nowMs: number) => {
    const rt = runtimeRef.current;
    const engine = getActiveRoadFighterEngine();
    const currentHud = hudRef.current;

    if (rt.nitroBufferedAtMs > 0) {
      const elapsed = nowMs - rt.nitroBufferedAtMs;
      if (elapsed > INPUT_BUFFER_WINDOW_MS || elapsed < 0) {
        rt.nitroBufferedAtMs = 0;
      } else if (canExecuteNitroNow(engine, currentHud)) {
        rt.nitroBufferedAtMs = 0;
        executeNitroImmediate();
      }
    }

    if (rt.jammerBufferedAtMs > 0) {
      const elapsed = nowMs - rt.jammerBufferedAtMs;
      if (elapsed > INPUT_BUFFER_WINDOW_MS || elapsed < 0) {
        rt.jammerBufferedAtMs = 0;
      } else if (canExecuteJammerNow(engine, currentHud)) {
        rt.jammerBufferedAtMs = 0;
        executeJammerImmediate();
      }
    }
  }, [executeJammerImmediate, executeNitroImmediate]);

  const bufferRafTick: FrameRequestCallback = useCallback(
    (nowMs: number) => {
      const rt = runtimeRef.current;
      rt.bufferRafId = 0;
      flushBufferedActions(nowMs);
      if (rt.nitroBufferedAtMs > 0 || rt.jammerBufferedAtMs > 0) {
        rt.bufferRafId = requestAnimationFrame(bufferRafTick);
      }
    },
    [flushBufferedActions]
  );

  const ensureBufferLoopRunning = useCallback(() => {
    const rt = runtimeRef.current;
    if (rt.bufferRafId === 0 && (rt.nitroBufferedAtMs > 0 || rt.jammerBufferedAtMs > 0)) {
      rt.bufferRafId = requestAnimationFrame(bufferRafTick);
    }
  }, [bufferRafTick]);

  // Re-check pending buffered taps immediately when HUD charge/cooldown updates
  useEffect(() => {
    const rt = runtimeRef.current;
    if (rt.nitroBufferedAtMs > 0 || rt.jammerBufferedAtMs > 0) {
      flushBufferedActions(performance.now());
    }
  }, [hud.nos, hud.nosActive, hud.jammerReady, hud.jammerActive, flushBufferedActions]);

  const resolveSteerDirFromSlots = useCallback((preferredDir?: -1 | 1): -1 | 0 | 1 => {
    const rt = runtimeRef.current;
    const hasLeft = rt.steerLeftPointerId !== NO_POINTER_ID;
    const hasRight = rt.steerRightPointerId !== NO_POINTER_ID;
    if (hasLeft && hasRight) {
      return preferredDir ?? rt.lastSteerDir;
    }
    if (hasLeft) return -1;
    if (hasRight) return 1;
    return 0;
  }, []);

  const clearPointerSlotsAndVisuals = useCallback(() => {
    cancelBufferLoop();
    const rt = runtimeRef.current;
    rt.steerLeftPointerId = NO_POINTER_ID;
    rt.steerRightPointerId = NO_POINTER_ID;
    rt.brakePointerId = NO_POINTER_ID;
    rt.acceleratePointerId = NO_POINTER_ID;
    rt.nitroPointerId = NO_POINTER_ID;
    rt.shiftPointerId = NO_POINTER_ID;
    rt.jammerPointerId = NO_POINTER_ID;
    rt.tcsPointerId = NO_POINTER_ID;
    rt.nitroBufferedAtMs = 0;
    rt.jammerBufferedAtMs = 0;
    rt.lastSteerDir = 0;

    setSteerDir(0);
    setBrakeActive(false);
    setGasActive(false);
    setNitroPressed(false);
    setShiftPressed(false);
    setJammerPressed(false);
    setTcsPressed(false);
  }, [cancelBufferLoop]);

  const clearAllInputStates = useCallback(() => {
    clearPointerSlotsAndVisuals();
    const engine = getActiveRoadFighterEngine();
    if (engine) {
      engine.input.left = false;
      engine.input.right = false;
      engine.input.steerAxis = 0;
      engine.input.brake = false;
      engine.input.accelerate = false;
      engine.input.nosJustPressed = false;
      engine.input.shiftJustPressed = false;
      resetInputs();
    } else {
      directEngineInput.left = false;
      directEngineInput.right = false;
      directEngineInput.steerAxis = 0;
      directEngineInput.brake = false;
      directEngineInput.accelerate = false;
      directEngineInput.nosJustPressed = false;
      directEngineInput.shiftJustPressed = false;
      propsRef.current.onSteerAxis?.(0);
      propsRef.current.onControlPress('left', false);
      propsRef.current.onControlPress('right', false);
      propsRef.current.onControlPress('brake', false);
      propsRef.current.onControlPress('accelerate', false);
    }
  }, [clearPointerSlotsAndVisuals]);

  const releasePointerByIdAcrossSlots = useCallback(
    (pointerId: number) => {
      const rt = runtimeRef.current;

      let steerChanged = false;
      if (rt.steerLeftPointerId === pointerId) {
        rt.steerLeftPointerId = NO_POINTER_ID;
        steerChanged = true;
      }
      if (rt.steerRightPointerId === pointerId) {
        rt.steerRightPointerId = NO_POINTER_ID;
        steerChanged = true;
      }
      if (steerChanged) {
        syncSteerToEngine(resolveSteerDirFromSlots(), false);
      }

      if (rt.brakePointerId === pointerId) {
        rt.brakePointerId = NO_POINTER_ID;
        syncHoldToEngine('brake', false);
        setBrakeActive(false);
      }
      if (rt.acceleratePointerId === pointerId) {
        rt.acceleratePointerId = NO_POINTER_ID;
        syncHoldToEngine('accelerate', false);
        setGasActive(false);
      }
      if (rt.nitroPointerId === pointerId) {
        rt.nitroPointerId = NO_POINTER_ID;
        setNitroPressed(false);
      }
      if (rt.shiftPointerId === pointerId) {
        rt.shiftPointerId = NO_POINTER_ID;
        setShiftPressed(false);
      }
      if (rt.jammerPointerId === pointerId) {
        rt.jammerPointerId = NO_POINTER_ID;
        setJammerPressed(false);
      }
      if (rt.tcsPointerId === pointerId) {
        rt.tcsPointerId = NO_POINTER_ID;
        setTcsPressed(false);
      }
    },
    [resolveSteerDirFromSlots, syncHoldToEngine, syncSteerToEngine]
  );

  useEffect(() => {
    const unregister = registerInputResetListener(clearPointerSlotsAndVisuals);
    const handleWindowBlur = () => {
      clearAllInputStates();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearAllInputStates();
      }
    };
    const handleGlobalPointerEnd = (ev: PointerEvent) => {
      releasePointerByIdAcrossSlots(ev.pointerId);
    };
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pointerup', handleGlobalPointerEnd);
    window.addEventListener('pointercancel', handleGlobalPointerEnd);
    return () => {
      unregister();
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pointerup', handleGlobalPointerEnd);
      window.removeEventListener('pointercancel', handleGlobalPointerEnd);
      clearAllInputStates();
    };
  }, [clearAllInputStates, clearPointerSlotsAndVisuals, releasePointerByIdAcrossSlots]);

  useEffect(() => {
    const el = deckRef.current;
    const canvasEl = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]');
    const preventNativeGesture = (e: Event) => {
      e.preventDefault();
    };
    if (el) {
      el.style.touchAction = 'none';
      el.addEventListener('contextmenu', preventNativeGesture);
      el.addEventListener('selectstart', preventNativeGesture);
      el.addEventListener('dragstart', preventNativeGesture);
      el.addEventListener('touchstart', preventNativeGesture, { passive: false });
      el.addEventListener('touchmove', preventNativeGesture, { passive: false });
      el.addEventListener('touchend', preventNativeGesture, { passive: false });
      el.addEventListener('touchcancel', preventNativeGesture, { passive: false });
    }
    if (canvasEl) {
      canvasEl.style.touchAction = 'none';
      canvasEl.addEventListener('touchstart', preventNativeGesture, { passive: false });
      canvasEl.addEventListener('touchmove', preventNativeGesture, { passive: false });
      canvasEl.addEventListener('touchend', preventNativeGesture, { passive: false });
      canvasEl.addEventListener('touchcancel', preventNativeGesture, { passive: false });
      canvasEl.addEventListener('pointerdown', preventNativeGesture, { passive: false });
    }
    return () => {
      if (el) {
        el.removeEventListener('contextmenu', preventNativeGesture);
        el.removeEventListener('selectstart', preventNativeGesture);
        el.removeEventListener('dragstart', preventNativeGesture);
        el.removeEventListener('touchstart', preventNativeGesture);
        el.removeEventListener('touchmove', preventNativeGesture);
        el.removeEventListener('touchend', preventNativeGesture);
        el.removeEventListener('touchcancel', preventNativeGesture);
      }
      if (canvasEl) {
        canvasEl.removeEventListener('touchstart', preventNativeGesture);
        canvasEl.removeEventListener('touchmove', preventNativeGesture);
        canvasEl.removeEventListener('touchend', preventNativeGesture);
        canvasEl.removeEventListener('touchcancel', preventNativeGesture);
        canvasEl.removeEventListener('pointerdown', preventNativeGesture);
      }
    };
  }, []);

  const applySteerPointerPosition = (pointerId: number, clientX: number, unlockAudio: boolean) => {
    const pad = steerPadRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const dir = computeDigitalSlideSteer(clientX, rect.left, rect.width);
    const rt = runtimeRef.current;
    if (dir < 0) {
      rt.steerLeftPointerId = pointerId;
      if (rt.steerRightPointerId === pointerId) {
        rt.steerRightPointerId = NO_POINTER_ID;
      }
    } else if (dir > 0) {
      rt.steerRightPointerId = pointerId;
      if (rt.steerLeftPointerId === pointerId) {
        rt.steerLeftPointerId = NO_POINTER_ID;
      }
    }
    const resolved = resolveSteerDirFromSlots(dir !== 0 ? dir : undefined);
    syncSteerToEngine(resolved, unlockAudio);
  };

  const handleSteerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    safeSetPointerCapture(e.currentTarget, e.pointerId);
    applySteerPointerPosition(e.pointerId, e.clientX, true);
  };

  const handleSteerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rt = runtimeRef.current;
    if (rt.steerLeftPointerId !== e.pointerId && rt.steerRightPointerId !== e.pointerId) {
      return;
    }
    e.preventDefault();
    applySteerPointerPosition(e.pointerId, e.clientX, false);
  };

  const handleSteerPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rt = runtimeRef.current;
    let removed = false;
    if (rt.steerLeftPointerId === e.pointerId) {
      rt.steerLeftPointerId = NO_POINTER_ID;
      removed = true;
    }
    if (rt.steerRightPointerId === e.pointerId) {
      rt.steerRightPointerId = NO_POINTER_ID;
      removed = true;
    }
    safeReleasePointerCapture(e.currentTarget, e.pointerId);
    if (!removed) return;
    syncSteerToEngine(resolveSteerDirFromSlots(), false);
  };

  const handleSteerPointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isPointerCaptured(e.currentTarget, e.pointerId)) {
      return;
    }
    handleSteerPointerEnd(e);
  };

  const handleHoldButtonDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    action: 'brake' | 'accelerate'
  ) => {
    e.preventDefault();
    const rt = runtimeRef.current;
    if (action === 'brake') {
      rt.brakePointerId = e.pointerId;
    } else {
      rt.acceleratePointerId = e.pointerId;
    }
    safeSetPointerCapture(e.currentTarget, e.pointerId);
    syncHoldToEngine(action, true);
    if (action === 'brake') {
      setBrakeActive(true);
      triggerMicroHaptic(vibrationEnabled, 8);
    } else {
      setGasActive(true);
    }
  };

  const handleHoldButtonEnd = (
    e: React.PointerEvent<HTMLButtonElement>,
    action: 'brake' | 'accelerate'
  ) => {
    e.preventDefault();
    const rt = runtimeRef.current;
    const isOwner =
      action === 'brake'
        ? rt.brakePointerId === e.pointerId
        : rt.acceleratePointerId === e.pointerId;
    safeReleasePointerCapture(e.currentTarget, e.pointerId);
    if (!isOwner) return;
    if (action === 'brake') {
      rt.brakePointerId = NO_POINTER_ID;
      syncHoldToEngine('brake', false);
      setBrakeActive(false);
    } else {
      rt.acceleratePointerId = NO_POINTER_ID;
      syncHoldToEngine('accelerate', false);
      setGasActive(false);
    }
  };

  const handleHoldButtonLeave = (
    e: React.PointerEvent<HTMLButtonElement>,
    action: 'brake' | 'accelerate'
  ) => {
    if (isPointerCaptured(e.currentTarget, e.pointerId)) {
      return;
    }
    handleHoldButtonEnd(e, action);
  };

  const handleTapButtonDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    action: 'nitro' | 'shift' | 'jammer' | 'tcs'
  ) => {
    e.preventDefault();
    const rt = runtimeRef.current;
    let wasIdle = false;
    if (action === 'nitro') {
      wasIdle = rt.nitroPointerId === NO_POINTER_ID;
      rt.nitroPointerId = e.pointerId;
    } else if (action === 'shift') {
      wasIdle = rt.shiftPointerId === NO_POINTER_ID;
      rt.shiftPointerId = e.pointerId;
    } else if (action === 'jammer') {
      wasIdle = rt.jammerPointerId === NO_POINTER_ID;
      rt.jammerPointerId = e.pointerId;
    } else {
      wasIdle = rt.tcsPointerId === NO_POINTER_ID;
      rt.tcsPointerId = e.pointerId;
    }
    safeSetPointerCapture(e.currentTarget, e.pointerId);

    if (wasIdle) {
      const engine = getActiveRoadFighterEngine();
      const currentHud = hudRef.current;
      if (action === 'nitro') {
        if (canExecuteNitroNow(engine, currentHud)) {
          rt.nitroBufferedAtMs = 0;
          executeNitroImmediate();
        } else {
          rt.nitroBufferedAtMs = performance.now();
          ensureBufferLoopRunning();
          engine?.audio.unlock();
        }
      } else if (action === 'jammer') {
        if (canExecuteJammerNow(engine, currentHud)) {
          rt.jammerBufferedAtMs = 0;
          executeJammerImmediate();
        } else {
          rt.jammerBufferedAtMs = performance.now();
          ensureBufferLoopRunning();
          engine?.audio.unlock();
        }
      } else if (action === 'shift') {
        if (engine) {
          engine.audio.unlock();
          engine.triggerManualShift();
        } else {
          propsRef.current.onShiftTap();
        }
        triggerMicroHaptic(vibrationEnabled, 8);
      } else if (action === 'tcs') {
        if (engine) {
          engine.audio.unlock();
          const next = engine.toggleTcs();
          setLocalTcsEnabled(next);
        } else {
          setLocalTcsEnabled((prev) => !prev);
        }
        triggerMicroHaptic(vibrationEnabled, 8);
      }
    }

    if (action === 'nitro') setNitroPressed(true);
    else if (action === 'shift') setShiftPressed(true);
    else if (action === 'jammer') setJammerPressed(true);
    else if (action === 'tcs') setTcsPressed(true);
  };

  const handleTapButtonEnd = (
    e: React.PointerEvent<HTMLButtonElement>,
    action: 'nitro' | 'shift' | 'jammer' | 'tcs'
  ) => {
    e.preventDefault();
    const rt = runtimeRef.current;
    let isOwner = false;
    if (action === 'nitro') {
      isOwner = rt.nitroPointerId === e.pointerId;
      if (isOwner) rt.nitroPointerId = NO_POINTER_ID;
    } else if (action === 'shift') {
      isOwner = rt.shiftPointerId === e.pointerId;
      if (isOwner) rt.shiftPointerId = NO_POINTER_ID;
    } else if (action === 'jammer') {
      isOwner = rt.jammerPointerId === e.pointerId;
      if (isOwner) rt.jammerPointerId = NO_POINTER_ID;
    } else {
      isOwner = rt.tcsPointerId === e.pointerId;
      if (isOwner) rt.tcsPointerId = NO_POINTER_ID;
    }
    safeReleasePointerCapture(e.currentTarget, e.pointerId);
    if (!isOwner) return;
    if (action === 'nitro') setNitroPressed(false);
    else if (action === 'shift') setShiftPressed(false);
    else if (action === 'jammer') setJammerPressed(false);
    else if (action === 'tcs') setTcsPressed(false);
  };

  const handleTapButtonLeave = (
    e: React.PointerEvent<HTMLButtonElement>,
    action: 'nitro' | 'shift' | 'jammer' | 'tcs'
  ) => {
    if (isPointerCaptured(e.currentTarget, e.pointerId)) {
      return;
    }
    handleTapButtonEnd(e, action);
  };

  const rpmPct = Math.max(0, Math.min(100, Math.round(hud.rpm * 100)));
  const activeRpmSegments = Math.max(
    hud.speedKmh > 0 ? 1 : 0,
    Math.min(RPM_SEGMENT_COUNT, Math.round((rpmPct / 100) * RPM_SEGMENT_COUNT))
  );

  const nitroReady = hud.nos >= 25 || hud.nosActive;
  const fillPct = Math.max(0, Math.min(100, Math.round(hud.nos)));
  const jammerReady = hud.jammerReady ?? true;
  const jammerChargePct = Math.max(0, Math.min(100, Math.round(hud.jammerCharge ?? 100)));

  const isSportMode = (extHud.driveMode ?? (hud.gear === 'HI' ? 'SPORT' : 'DRIVE')) === 'SPORT';
  const liveEngineForTcs = getActiveRoadFighterEngine();
  const tcsOn =
    liveEngineForTcs && typeof liveEngineForTcs.isTcsEnabled === 'function'
      ? liveEngineForTcs.isTcsEnabled()
      : typeof extHud.tcsEnabled === 'boolean'
        ? extHud.tcsEnabled
        : localTcsEnabled;

  const pHp = hud.playerHp ?? 200;
  const pMax = hud.playerMaxHp ?? 200;
  const damagePct = Math.max(
    0,
    Math.min(100, Math.round(((pMax - Math.max(0, pHp)) / Math.max(1, pMax)) * 100))
  );
  const isHighDamage = damagePct >= 65;

  const fuelPct = Math.max(0, Math.min(100, Math.round(hud.fuel)));
  const isLowFuel = Boolean(hud.lowFuelWarning || fuelPct < 25);

  const arrowsLeftLit = steerDir < 0;
  const arrowsRightLit = steerDir > 0;
  const gasPedalLit = gasActive || (autoGas && !brakeActive && hud.speedKmh > 5);

  return (
    <div
      ref={deckRef}
      data-testid="portrait-touch-deck"
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-x-0 bottom-0 z-30 pointer-events-none px-2.5 pt-1 pb-[env(safe-area-inset-bottom)] select-none [-webkit-touch-callout:none]"
    >
      <div className="pointer-events-none flex w-full items-end justify-between gap-1.5 pb-2">
        {/* ========================================================================
            1. CANTO INFERIOR ESQUERDO (Direção):
            Dois botões ergonômicos lado a lado (ESQ e DIR) com formato chanfrado esportivo,
            vidro/carbono escuro translúcido e setas LED que acendem forte ao toque.
           ======================================================================== */}
        <div
          ref={steerPadRef}
          role="group"
          aria-label="Direção direta esquerda e direita"
          data-touch-control="true"
          data-testid="portrait-steer-cluster"
          style={CONTROL_TOUCH_STYLE}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handleSteerPointerDown}
          onPointerMove={handleSteerPointerMove}
          onPointerUp={handleSteerPointerEnd}
          onPointerLeave={handleSteerPointerLeave}
          onPointerCancel={handleSteerPointerEnd}
          onLostPointerCapture={handleSteerPointerEnd}
          className="pointer-events-auto flex items-end gap-1.5 shrink-0 touch-none select-none [-webkit-touch-callout:none]"
        >
          {/* Botão ESQ */}
          <div
            data-testid="steer-left-zone"
            style={GLASS_CARBON_SURFACE_STYLE}
            className={`relative flex h-[68px] w-[62px] flex-col items-center justify-center rounded-tl-md rounded-br-md rounded-tr-2xl rounded-bl-2xl bg-slate-950/80 border transition-all duration-75 touch-none select-none active:scale-95 ${
              arrowsLeftLit
                ? 'scale-95 border-cyan-300/85 bg-cyan-950/65 text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,0.5),inset_0_0_14px_rgba(34,211,238,0.3)]'
                : 'border-white/15 text-slate-200/85 shadow-[0_6px_16px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]'
            }`}
          >
            {/* Barra de LED chanfrada superior */}
            <span
              className={`h-1 w-7 rounded-full mb-1 transition-all duration-75 ${
                arrowsLeftLit
                  ? 'bg-cyan-300 shadow-[0_0_10px_rgba(34,211,238,1)]'
                  : 'bg-white/20'
              }`}
            />
            <span
              className={`font-arcade text-2xl font-bold leading-none transition-transform duration-75 ${
                arrowsLeftLit
                  ? 'scale-110 text-cyan-200 drop-shadow-[0_0_12px_rgba(34,211,238,1)]'
                  : 'text-slate-300'
              }`}
            >
              &lt;
            </span>
            <span
              className={`mt-1.5 font-arcade text-[7.5px] font-bold uppercase tracking-widest ${
                arrowsLeftLit ? 'text-cyan-200' : 'text-slate-400'
              }`}
            >
              ESQ
            </span>
          </div>

          {/* Botão DIR */}
          <div
            data-testid="steer-right-zone"
            style={GLASS_CARBON_SURFACE_STYLE}
            className={`relative flex h-[68px] w-[62px] flex-col items-center justify-center rounded-tl-2xl rounded-br-2xl rounded-tr-md rounded-bl-md bg-slate-950/80 border transition-all duration-75 touch-none select-none active:scale-95 ${
              arrowsRightLit
                ? 'scale-95 border-cyan-300/85 bg-cyan-950/65 text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,0.5),inset_0_0_14px_rgba(34,211,238,0.3)]'
                : 'border-white/15 text-slate-200/85 shadow-[0_6px_16px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]'
            }`}
          >
            {/* Barra de LED chanfrada superior */}
            <span
              className={`h-1 w-7 rounded-full mb-1 transition-all duration-75 ${
                arrowsRightLit
                  ? 'bg-cyan-300 shadow-[0_0_10px_rgba(34,211,238,1)]'
                  : 'bg-white/20'
              }`}
            />
            <span
              className={`font-arcade text-2xl font-bold leading-none transition-transform duration-75 ${
                arrowsRightLit
                  ? 'scale-110 text-cyan-200 drop-shadow-[0_0_12px_rgba(34,211,238,1)]'
                  : 'text-slate-300'
              }`}
            >
              &gt;
            </span>
            <span
              className={`mt-1.5 font-arcade text-[7.5px] font-bold uppercase tracking-widest ${
                arrowsRightLit ? 'text-cyan-200' : 'text-slate-400'
              }`}
            >
              DIR
            </span>
          </div>
        </div>

        {/* ========================================================================
            2. CENTRO INFERIOR (Rente à borda, sem tapar a pista):
            Mini-pílula translúcida bem baixa e fina com KM/H digital, barra fina de RPM em LED
            e mini luzes-espia (DMG, TCS ON/OFF, reserva ⛽).
           ======================================================================== */}
        <div
          data-testid="deck-telemetry-strip"
          className="pointer-events-none flex flex-col items-center justify-center rounded-full bg-slate-950/80 border border-white/15 px-2.5 py-1 shadow-[0_4px_14px_rgba(0,0,0,0.55)] shrink min-w-0"
        >
          <div className="flex items-center gap-1.5">
            {/* KM/H digital */}
            <div className="flex items-baseline gap-0.5 shrink-0">
              <span className="font-arcade text-[12px] font-bold leading-none text-cyan-50 tabular-nums drop-shadow-[0_0_6px_rgba(56,189,248,0.5)]">
                {hud.speedKmh.toString().padStart(3, '0')}
              </span>
              <span className="font-arcade text-[6px] font-bold uppercase leading-none text-cyan-300/85">
                KM/H
              </span>
            </div>

            {/* Mini luzes-espia discretas (reserva ⛽, DMG, TCS ON/OFF sincronizado) */}
            <div className="flex items-center gap-0.5 shrink-0">
              <span
                data-testid="cluster-fuel-warning-light"
                title="Luz-espia Reserva de Gasolina"
                className={`inline-flex items-center justify-center rounded-full px-1 py-[1px] font-arcade text-[6.5px] font-bold leading-none border ${
                  isLowFuel
                    ? 'bg-orange-500/30 border-orange-400/80 text-orange-300 shadow-[0_0_6px_rgba(251,146,60,0.9)] [animation:pulse_0.45s_ease-in-out_infinite]'
                    : 'bg-white/[0.03] border-white/10 text-slate-500'
                }`}
              >
                ⛽
              </span>

              <span
                data-testid="cluster-damage-warning-light"
                title="Luz-espia Alerta de Dano"
                className={`inline-flex items-center justify-center rounded-full px-1 py-[1px] font-arcade text-[6px] font-bold uppercase leading-none border ${
                  isHighDamage
                    ? 'bg-red-500/30 border-red-400/85 text-red-200 shadow-[0_0_6px_rgba(239,68,68,0.9)] [animation:pulse_0.5s_ease-in-out_infinite]'
                    : 'bg-white/[0.03] border-white/10 text-slate-500'
                }`}
              >
                DMG
              </span>

              <span
                data-testid="cluster-tcs-warning-light"
                data-tcs-state={tcsOn ? 'on' : 'off'}
                title="Luz-espia Controle de Tração"
                className={`inline-flex items-center justify-center rounded-full px-1 py-[1px] font-arcade text-[6px] font-bold uppercase leading-none border ${
                  tcsOn
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200'
                    : 'bg-amber-500/30 border-amber-400/85 text-amber-200 shadow-[0_0_6px_rgba(245,158,11,0.85)]'
                }`}
              >
                {tcsOn ? 'TCS ON' : 'TCS OFF'}
              </span>
            </div>
          </div>

          {/* Barra fina de RPM em LED */}
          <div
            aria-label={`Tacômetro RPM ${rpmPct}%`}
            className="mt-1 flex w-full min-w-[78px] items-center gap-[1.5px] h-[3.5px] rounded-full bg-black/70 px-1 py-[0.5px]"
          >
            {Array.from({ length: RPM_SEGMENT_COUNT }).map((_, idx) => {
              const segNum = idx + 1;
              const isLit = segNum <= activeRpmSegments;
              const isRedline = segNum >= 10;
              const isAmber = segNum >= 7 && segNum < 10;
              const litClass = isRedline
                ? 'bg-red-500 shadow-[0_0_4px_rgba(239,68,68,0.95)]'
                : isAmber
                ? 'bg-amber-400 shadow-[0_0_4px_rgba(251,191,36,0.85)]'
                : 'bg-emerald-400 shadow-[0_0_4px_rgba(52,211,153,0.8)]';
              const unlitClass = isRedline
                ? 'bg-red-950/45'
                : isAmber
                ? 'bg-amber-950/40'
                : 'bg-emerald-950/35';
              return (
                <div
                  key={segNum}
                  className={`flex-1 h-full rounded-[1px] transition-colors duration-75 ${
                    isLit ? litClass : unlitClass
                  } ${isLit && isRedline && rpmPct >= 92 ? 'animate-pulse' : ''}`}
                />
              );
            })}
          </div>
        </div>

        {/* ========================================================================
            3. CANTO INFERIOR DIREITO (Console Esportivo Vertical Compacto):
            - Na borda direita acima do Nitro: pílulas táteis para PULSO, DRIVE/SPORT e TCS ON/OFF
            - Logo acima dos pedais: Botão NITRO com barra de carga ciano brilhante
            - Na base: Pedal FREIO / DRIFT (detalhe vermelho) e Pedal GÁS (detalhe verde/ciano) lado a lado
           ======================================================================== */}
        <div
          data-testid="portrait-action-grid"
          onContextMenu={(e) => e.preventDefault()}
          className="pointer-events-none flex flex-col items-end gap-1.5 shrink-0 w-[138px] select-none [-webkit-touch-callout:none]"
        >
          {/* Pílulas táteis compactas na borda direita acima do Nitro */}
          <div className="pointer-events-none flex flex-col items-end gap-1 w-full">
            {/* Pílula PULSO */}
            {onJammerTap && (
              <div
                data-testid="tactical-jammer-slot"
                className="pointer-events-none flex justify-end w-full"
              >
                <button
                  type="button"
                  tabIndex={-1}
                  data-touch-control="true"
                  data-testid="jammer-pulse-button"
                  data-jammer-ready={jammerReady ? 'true' : 'false'}
                  aria-disabled={!jammerReady}
                  style={GLASS_CARBON_SURFACE_STYLE}
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={(e) => handleTapButtonDown(e, 'jammer')}
                  onPointerUp={(e) => handleTapButtonEnd(e, 'jammer')}
                  onPointerLeave={(e) => handleTapButtonLeave(e, 'jammer')}
                  onPointerCancel={(e) => handleTapButtonEnd(e, 'jammer')}
                  onLostPointerCapture={(e) => handleTapButtonEnd(e, 'jammer')}
                  aria-label="Ativar Pulso Tático Anti-Cerco e Anti-EMP"
                  className={`pointer-events-auto relative overflow-hidden flex h-[22px] w-full items-center justify-between rounded-full bg-slate-950/80 border px-2.5 font-arcade text-[7px] font-bold leading-none transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                    jammerPressed && jammerReady
                      ? 'scale-95 border-emerald-300 bg-emerald-950/70 text-white'
                      : jammerReady
                        ? 'border-emerald-400/45 text-emerald-200 shadow-[0_2px_10px_rgba(16,185,129,0.22)]'
                        : 'border-white/15 text-slate-400'
                  }`}
                >
                  <div
                    className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-500/25 to-cyan-400/15"
                    style={{ width: `${jammerChargePct}%` }}
                  />
                  <span className="relative z-10 flex items-center gap-1">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        jammerReady
                          ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,1)]'
                          : 'bg-slate-600'
                      }`}
                    />
                    <span className="text-emerald-300">⚡</span>
                    <span>PULSO</span>
                  </span>
                  <span className="relative z-10 text-[6.5px] tabular-nums text-emerald-300/95">
                    {jammerReady ? 'PRONTO' : `${hud.jammerCooldownSec ?? 0}s`}
                  </span>
                </button>
              </div>
            )}

            {/* Pílulas DRIVE / SPORT e TCS ON / OFF lado a lado na borda direita */}
            <div className="pointer-events-none flex items-center justify-end gap-1 w-full">
              {/* Pílula DRIVE / SPORT */}
              <button
                type="button"
                tabIndex={-1}
                data-touch-control="true"
                data-testid="manual-shift-button"
                style={GLASS_CARBON_SURFACE_STYLE}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => handleTapButtonDown(e, 'shift')}
                onPointerUp={(e) => handleTapButtonEnd(e, 'shift')}
                onPointerLeave={(e) => handleTapButtonLeave(e, 'shift')}
                onPointerCancel={(e) => handleTapButtonEnd(e, 'shift')}
                onLostPointerCapture={(e) => handleTapButtonEnd(e, 'shift')}
                aria-label="Alternar modo de condução DRIVE ou SPORT"
                className={`pointer-events-auto flex-1 flex h-[24px] items-center justify-center gap-1 rounded-full bg-slate-950/80 border px-2 font-arcade text-[7.5px] font-bold leading-none transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                  shiftPressed
                    ? 'scale-95 border-white bg-slate-800/75 text-white'
                    : isSportMode
                      ? 'border-red-400/55 text-red-200 shadow-[0_2px_10px_rgba(239,68,68,0.25)]'
                      : 'border-emerald-400/50 text-emerald-200 shadow-[0_2px_10px_rgba(16,185,129,0.2)]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    isSportMode
                      ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,1)]'
                      : 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,1)]'
                  }`}
                />
                <span data-testid="speedometer-gear-badge">
                  {isSportMode ? 'SPORT' : 'DRIVE'}
                </span>
              </button>

              {/* Pílula TCS ON / OFF */}
              <button
                type="button"
                tabIndex={-1}
                data-touch-control="true"
                data-testid="tcs-toggle-button"
                data-tcs-state={tcsOn ? 'on' : 'off'}
                style={GLASS_CARBON_SURFACE_STYLE}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => handleTapButtonDown(e, 'tcs')}
                onPointerUp={(e) => handleTapButtonEnd(e, 'tcs')}
                onPointerLeave={(e) => handleTapButtonLeave(e, 'tcs')}
                onPointerCancel={(e) => handleTapButtonEnd(e, 'tcs')}
                onLostPointerCapture={(e) => handleTapButtonEnd(e, 'tcs')}
                aria-label="Alternar Controle de Tração TCS ON ou OFF"
                className={`pointer-events-auto flex-1 flex h-[24px] items-center justify-center gap-1 rounded-full bg-slate-950/80 border px-2 font-arcade text-[7px] font-bold leading-none transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                  tcsPressed
                    ? 'scale-95 border-white bg-slate-800/75 text-white'
                    : tcsOn
                      ? 'border-cyan-400/45 text-cyan-200 shadow-[0_2px_10px_rgba(34,211,238,0.2)]'
                      : 'border-amber-400/65 text-amber-300 shadow-[0_2px_10px_rgba(245,158,11,0.28)] animate-pulse'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    tcsOn
                      ? 'bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,1)]'
                      : 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,1)]'
                  }`}
                />
                <span>{tcsOn ? 'TCS ON' : 'TCS OFF'}</span>
              </button>
            </div>
          </div>

          {/* Logo acima dos pedais: Botão NITRO com barra de carga ciano brilhante */}
          <button
            type="button"
            tabIndex={-1}
            data-touch-control="true"
            data-testid="nitro-cylinder"
            data-nos-full={fillPct >= 100 ? 'true' : 'false'}
            aria-disabled={!nitroReady}
            style={GLASS_CARBON_SURFACE_STYLE}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => handleTapButtonDown(e, 'nitro')}
            onPointerUp={(e) => handleTapButtonEnd(e, 'nitro')}
            onPointerLeave={(e) => handleTapButtonLeave(e, 'nitro')}
            onPointerCancel={(e) => handleTapButtonEnd(e, 'nitro')}
            onLostPointerCapture={(e) => handleTapButtonEnd(e, 'nitro')}
            aria-label="Ativar Nitro NOS"
            className={`pointer-events-auto relative w-full h-[32px] overflow-hidden flex flex-col justify-between rounded-xl bg-slate-950/80 border px-2.5 py-1.5 font-arcade leading-none transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
              (nitroPressed && nitroReady) || hud.nosActive
                ? 'scale-95 border-cyan-300 bg-cyan-950/70 text-white shadow-[0_0_16px_rgba(34,211,238,0.55)]'
                : nitroReady
                  ? 'border-cyan-400/50 text-cyan-100 shadow-[0_4px_14px_rgba(0,0,0,0.5),inset_0_0_10px_rgba(34,211,238,0.16)]'
                  : 'border-white/15 text-slate-400 shadow-[0_4px_12px_rgba(0,0,0,0.45)]'
            }`}
          >
            <div
              className={`pointer-events-none absolute inset-y-0 left-0 ${
                hud.nosActive
                  ? 'bg-gradient-to-r from-cyan-400/45 to-sky-300/35'
                  : nitroReady
                    ? 'bg-gradient-to-r from-cyan-500/30 to-sky-400/20'
                    : 'bg-cyan-500/10'
              }`}
              style={{ width: `${fillPct}%` }}
            />
            <div className="relative z-10 flex items-center justify-between w-full">
              <span className="flex items-center gap-1 text-[8.5px] font-bold tracking-wider">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    nitroReady
                      ? 'bg-cyan-300 shadow-[0_0_6px_rgba(34,211,238,1)]'
                      : 'bg-slate-600'
                  }`}
                />
                <span>NITRO</span>
              </span>
              <span className="text-[8px] font-bold text-cyan-300 tabular-nums">{fillPct}%</span>
            </div>
            {/* Barra de carga ciano brilhante */}
            <div className="relative z-10 w-full h-[3.5px] rounded-full bg-black/75 overflow-hidden border border-cyan-400/25">
              <div
                className={`h-full transition-all duration-75 ${
                  nitroReady
                    ? 'bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,1)]'
                    : 'bg-cyan-600/60'
                }`}
                style={{ width: `${fillPct}%` }}
              />
            </div>
          </button>

          {/* Na base: Pedal FREIO / DRIFT (detalhe vermelho) e Pedal GÁS (detalhe verde/ciano) lado a lado */}
          <div className="pointer-events-none flex items-stretch gap-1.5 w-full h-[54px]">
            {/* Pedal FREIO / DRIFT */}
            <button
              type="button"
              tabIndex={-1}
              data-touch-control="true"
              data-testid="brake-drift-button"
              style={GLASS_CARBON_SURFACE_STYLE}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => handleHoldButtonDown(e, 'brake')}
              onPointerUp={(e) => handleHoldButtonEnd(e, 'brake')}
              onPointerLeave={(e) => handleHoldButtonLeave(e, 'brake')}
              onPointerCancel={(e) => handleHoldButtonEnd(e, 'brake')}
              onLostPointerCapture={(e) => handleHoldButtonEnd(e, 'brake')}
              aria-label="Freio e Drift"
              className={`pointer-events-auto relative overflow-hidden flex-1 flex flex-col items-center justify-center rounded-xl bg-slate-950/80 border font-arcade leading-tight transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                brakeActive
                  ? 'scale-95 border-red-400 bg-red-950/70 text-white shadow-[0_0_16px_rgba(248,113,113,0.5)]'
                  : 'border-white/15 text-red-100 shadow-[0_6px_16px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]'
              }`}
            >
              {/* Detalhe vermelho superior do pedal */}
              <span
                className={`pointer-events-none absolute top-0 inset-x-0 h-[3px] ${
                  brakeActive
                    ? 'bg-red-400 shadow-[0_0_10px_rgba(248,113,113,1)]'
                    : 'bg-red-500/90'
                }`}
              />
              {/* Ranhuras de pedal esportivo */}
              <span className="pointer-events-none mb-1 flex items-center gap-1 opacity-60">
                <span className="h-0.5 w-2.5 rounded-full bg-red-400/70" />
                <span className="h-0.5 w-2.5 rounded-full bg-red-400/70" />
              </span>
              <span className="relative z-10 text-[8.5px] font-bold tracking-wider text-red-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                FREIO
              </span>
              <span className="relative z-10 text-[6.5px] font-bold tracking-widest text-red-300/90">
                DRIFT
              </span>
            </button>

            {/* Pedal GÁS */}
            <button
              type="button"
              tabIndex={-1}
              data-touch-control="true"
              data-testid="gas-pedal-button"
              style={GLASS_CARBON_SURFACE_STYLE}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => handleHoldButtonDown(e, 'accelerate')}
              onPointerUp={(e) => handleHoldButtonEnd(e, 'accelerate')}
              onPointerLeave={(e) => handleHoldButtonLeave(e, 'accelerate')}
              onPointerCancel={(e) => handleHoldButtonEnd(e, 'accelerate')}
              onLostPointerCapture={(e) => handleHoldButtonEnd(e, 'accelerate')}
              aria-label="Acelerar"
              className={`pointer-events-auto relative overflow-hidden flex-1 flex flex-col items-center justify-center rounded-xl bg-slate-950/80 border font-arcade leading-tight transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                gasActive
                  ? 'scale-95 border-emerald-300 bg-emerald-950/70 text-white shadow-[0_0_16px_rgba(52,211,153,0.5)]'
                  : gasPedalLit
                    ? 'border-emerald-400/45 text-emerald-100 shadow-[0_6px_16px_rgba(0,0,0,0.55),inset_0_0_10px_rgba(16,185,129,0.18)]'
                    : 'border-white/15 text-emerald-100/90 shadow-[0_6px_16px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]'
              }`}
            >
              {/* Detalhe verde/ciano superior do pedal */}
              <span
                className={`pointer-events-none absolute top-0 inset-x-0 h-[3px] bg-gradient-to-r from-emerald-400 to-cyan-400 ${
                  gasActive || gasPedalLit
                    ? 'shadow-[0_0_10px_rgba(52,211,153,0.95)]'
                    : 'opacity-85'
                }`}
              />
              {/* Ranhuras de pedal esportivo */}
              <span className="pointer-events-none mb-1 flex items-center gap-1 opacity-60">
                <span className="h-0.5 w-2.5 rounded-full bg-emerald-300/75" />
                <span className="h-0.5 w-2.5 rounded-full bg-cyan-300/75" />
              </span>
              <span className="relative z-10 text-[9.5px] font-bold tracking-wider text-emerald-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                GÁS
              </span>
              <span className="relative z-10 text-[6px] font-bold tracking-widest text-cyan-300/85">
                {autoGas && !gasActive ? 'AUTO' : 'ACCEL'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
