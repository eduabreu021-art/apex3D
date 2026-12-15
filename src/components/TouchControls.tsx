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
      className="fixed inset-x-0 bottom-0 z-30 pointer-events-none px-3 sm:px-5 pt-1 pb-[max(8px,env(safe-area-inset-bottom))] select-none [-webkit-touch-callout:none]"
    >
      <div className="pointer-events-none flex w-full items-end justify-between gap-2">
        {/* ========================================================================
            1. CANTO INFERIOR ESQUERDO: Botões ESQ e DIR lado a lado para o polegar esquerdo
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
          className="pointer-events-auto flex items-end gap-2 shrink-0 touch-none select-none [-webkit-touch-callout:none]"
        >
          {/* Botão ESQ */}
          <div
            data-testid="steer-left-zone"
            style={GLASS_CARBON_SURFACE_STYLE}
            className={`relative flex h-[62px] w-[72px] sm:h-[68px] sm:w-[78px] flex-col items-center justify-center rounded-tl-md rounded-br-md rounded-tr-2xl rounded-bl-2xl bg-[#0B0F14]/86 border transition-all duration-75 touch-none select-none active:scale-95 ${
              arrowsLeftLit
                ? 'scale-95 border-cyan-300/90 bg-cyan-950/75 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                : 'border-white/15 text-slate-200/90 shadow-[0_6px_14px_rgba(0,0,0,0.55)]'
            }`}
          >
            <span
              className={`h-1 w-8 rounded-full mb-1 transition-all duration-75 ${
                arrowsLeftLit ? 'bg-cyan-300' : 'bg-white/20'
              }`}
            />
            <span
              className={`font-arcade text-2xl font-bold leading-none transition-transform duration-75 ${
                arrowsLeftLit ? 'scale-110 text-cyan-200' : 'text-slate-200'
              }`}
            >
              &lt;
            </span>
            <span
              className={`mt-1 font-arcade text-[8px] font-bold uppercase tracking-widest ${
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
            className={`relative flex h-[62px] w-[72px] sm:h-[68px] sm:w-[78px] flex-col items-center justify-center rounded-tl-2xl rounded-br-2xl rounded-tr-md rounded-bl-md bg-[#0B0F14]/86 border transition-all duration-75 touch-none select-none active:scale-95 ${
              arrowsRightLit
                ? 'scale-95 border-cyan-300/90 bg-cyan-950/75 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.45)]'
                : 'border-white/15 text-slate-200/90 shadow-[0_6px_14px_rgba(0,0,0,0.55)]'
            }`}
          >
            <span
              className={`h-1 w-8 rounded-full mb-1 transition-all duration-75 ${
                arrowsRightLit ? 'bg-cyan-300' : 'bg-white/20'
              }`}
            />
            <span
              className={`font-arcade text-2xl font-bold leading-none transition-transform duration-75 ${
                arrowsRightLit ? 'scale-110 text-cyan-200' : 'text-slate-200'
              }`}
            >
              &gt;
            </span>
            <span
              className={`mt-1 font-arcade text-[8px] font-bold uppercase tracking-widest ${
                arrowsRightLit ? 'text-cyan-200' : 'text-slate-400'
              }`}
            >
              DIR
            </span>
          </div>
        </div>

        {/* ========================================================================
            2. CENTRO INFERIOR RENTE À BORDA: Barra horizontal compacta com Velocímetro, RPM e Nitro
           ======================================================================== */}
        <div
          data-testid="deck-telemetry-strip"
          className="pointer-events-none flex items-center gap-2.5 sm:gap-3 rounded-lg bg-[#0B0F14]/88 border border-white/15 px-3 py-1.5 shadow-[0_4px_14px_rgba(0,0,0,0.55)] shrink min-w-0"
        >
          {/* Velocímetro KM/H */}
          <div className="flex items-baseline gap-1 shrink-0">
            <span className="font-arcade text-base sm:text-lg font-bold leading-none text-white tabular-nums">
              {hud.speedKmh.toString().padStart(3, '0')}
            </span>
            <span className="font-arcade text-[7.5px] font-bold uppercase leading-none text-cyan-300">
              KM/H
            </span>
          </div>

          <span aria-hidden="true" className="h-5 w-px bg-white/15 shrink-0" />

          {/* Barra de RPM em LEDs */}
          <div className="flex flex-col gap-0.5 min-w-[78px] sm:min-w-[104px]">
            <div className="flex items-center justify-between font-arcade text-[7px] font-bold uppercase tracking-wider leading-none">
              <span className="text-slate-400">RPM</span>
              <span className={rpmPct >= 85 ? 'text-red-400' : 'text-amber-300'}>
                {hud.gear}
              </span>
            </div>
            <div
              aria-label={`Tacômetro RPM ${rpmPct}%`}
              className="flex w-full items-center gap-[1.5px] h-[5px] rounded-full bg-black/75 px-1 py-[0.5px]"
            >
              {Array.from({ length: RPM_SEGMENT_COUNT }).map((_, idx) => {
                const segNum = idx + 1;
                const isLit = segNum <= activeRpmSegments;
                const isRedline = segNum >= 10;
                const isAmber = segNum >= 7 && segNum < 10;
                const litClass = isRedline
                  ? 'bg-red-500'
                  : isAmber
                  ? 'bg-amber-400'
                  : 'bg-emerald-400';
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

          <span aria-hidden="true" className="h-5 w-px bg-white/15 shrink-0" />

          {/* Barra de Nitro */}
          <div className="flex flex-col gap-0.5 min-w-[66px] sm:min-w-[84px]">
            <div className="flex items-center justify-between font-arcade text-[7px] font-bold uppercase tracking-wider leading-none">
              <span className={hud.nosActive ? 'text-cyan-200' : 'text-cyan-300'}>NITRO</span>
              <span className="text-cyan-200 tabular-nums">{fillPct}%</span>
            </div>
            <div className="h-[5px] w-full overflow-hidden rounded-full bg-black/75 border border-cyan-400/25">
              <div
                className={`h-full transition-all duration-75 ${
                  hud.nosActive
                    ? 'bg-sky-300'
                    : nitroReady
                      ? 'bg-cyan-400'
                      : 'bg-cyan-700/70'
                }`}
                style={{ width: `${fillPct}%` }}
              />
            </div>
          </div>

          {/* Luzes-espia discretas apenas quando alerta ativo */}
          {(isLowFuel || isHighDamage) && (
            <div className="hidden sm:flex items-center gap-1 shrink-0">
              {isLowFuel && (
                <span
                  data-testid="cluster-fuel-warning-light"
                  title="Reserva de Gasolina"
                  className="inline-flex items-center justify-center rounded px-1 py-0.5 font-arcade text-[7px] font-bold leading-none border bg-orange-500/30 border-orange-400/80 text-orange-200 [animation:pulse_0.45s_ease-in-out_infinite]"
                >
                  ⛽
                </span>
              )}
              {isHighDamage && (
                <span
                  data-testid="cluster-damage-warning-light"
                  title="Alerta de Dano"
                  className="inline-flex items-center justify-center rounded px-1 py-0.5 font-arcade text-[7px] font-bold uppercase leading-none border bg-red-500/30 border-red-400/85 text-red-200 [animation:pulse_0.5s_ease-in-out_infinite]"
                >
                  DMG
                </span>
              )}
            </div>
          )}
        </div>

        {/* ========================================================================
            3. CANTO INFERIOR DIREITO:
            - Topo: indicadores compactos DRIVE e TCS
            - Meio (logo acima dos pedais): NITRO e PULSO lado a lado
            - Base: pedais FREIO / DRIFT e GÁS lado a lado
           ======================================================================== */}
        <div
          data-testid="portrait-action-grid"
          onContextMenu={(e) => e.preventDefault()}
          className="pointer-events-none flex flex-col items-end gap-1.5 shrink-0 w-[166px] sm:w-[186px] select-none [-webkit-touch-callout:none]"
        >
          {/* Indicadores compactos DRIVE / SPORT e TCS ON / OFF */}
          <div className="pointer-events-none grid grid-cols-2 gap-1.5 w-full">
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
              className={`pointer-events-auto flex h-[22px] items-center justify-center gap-1 rounded-md bg-[#0B0F14]/86 border px-1.5 font-arcade text-[7.5px] font-bold leading-none transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                shiftPressed
                  ? 'scale-95 border-white bg-slate-800/80 text-white'
                  : isSportMode
                    ? 'border-red-400/55 text-red-200'
                    : 'border-emerald-400/50 text-emerald-200'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  isSportMode ? 'bg-red-500' : 'bg-emerald-400'
                }`}
              />
              <span data-testid="speedometer-gear-badge">
                {isSportMode ? 'SPORT' : 'DRIVE'}
              </span>
            </button>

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
              className={`pointer-events-auto flex h-[22px] items-center justify-center gap-1 rounded-md bg-[#0B0F14]/86 border px-1.5 font-arcade text-[7.5px] font-bold leading-none transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                tcsPressed
                  ? 'scale-95 border-white bg-slate-800/80 text-white'
                  : tcsOn
                    ? 'border-cyan-400/45 text-cyan-200'
                    : 'border-amber-400/65 text-amber-300 animate-pulse'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  tcsOn ? 'bg-cyan-400' : 'bg-amber-400'
                }`}
              />
              <span data-testid="cluster-tcs-warning-light">
                {tcsOn ? 'TCS ON' : 'TCS OFF'}
              </span>
            </button>
          </div>

          {/* Logo acima dos pedais: NITRO e PULSO lado a lado */}
          <div className="pointer-events-none grid grid-cols-2 gap-1.5 w-full">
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
              className={`pointer-events-auto relative h-[30px] overflow-hidden flex items-center justify-between rounded-lg bg-[#0B0F14]/88 border px-2 font-arcade leading-none transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                !onJammerTap ? 'col-span-2' : ''
              } ${
                (nitroPressed && nitroReady) || hud.nosActive
                  ? 'scale-95 border-cyan-300 bg-cyan-950/75 text-white'
                  : nitroReady
                    ? 'border-cyan-400/55 text-cyan-100'
                    : 'border-white/15 text-slate-400'
              }`}
            >
              <div
                className="pointer-events-none absolute inset-y-0 left-0 bg-cyan-500/25"
                style={{ width: `${fillPct}%` }}
              />
              <span className="relative z-10 text-[8.5px] font-bold tracking-wider">NITRO</span>
              <span className="relative z-10 text-[7.5px] font-bold text-cyan-300 tabular-nums">
                {fillPct}%
              </span>
            </button>

            {onJammerTap && (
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
                className={`pointer-events-auto relative h-[30px] overflow-hidden flex items-center justify-between rounded-lg bg-[#0B0F14]/88 border px-2 font-arcade leading-none transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                  jammerPressed && jammerReady
                    ? 'scale-95 border-emerald-300 bg-emerald-950/75 text-white'
                    : jammerReady
                      ? 'border-emerald-400/55 text-emerald-200'
                      : 'border-white/15 text-slate-400'
                }`}
              >
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 bg-emerald-500/22"
                  style={{ width: `${jammerChargePct}%` }}
                />
                <span className="relative z-10 flex items-center gap-0.5 text-[8.5px] font-bold tracking-wider">
                  <span className="text-emerald-300">⚡</span>
                  <span>PULSO</span>
                </span>
                <span className="relative z-10 text-[7px] font-bold tabular-nums text-emerald-300">
                  {jammerReady ? 'OK' : `${hud.jammerCooldownSec ?? 0}s`}
                </span>
              </button>
            )}
          </div>

          {/* Na base: Pedal FREIO / DRIFT e Pedal GÁS lado a lado */}
          <div className="pointer-events-none flex items-stretch gap-1.5 w-full h-[52px] sm:h-[56px]">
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
              className={`pointer-events-auto relative overflow-hidden flex-1 flex flex-col items-center justify-center rounded-xl bg-[#0B0F14]/88 border font-arcade leading-tight transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                brakeActive
                  ? 'scale-95 border-red-400 bg-red-950/75 text-white shadow-[0_0_14px_rgba(248,113,113,0.45)]'
                  : 'border-white/15 text-red-100 shadow-[0_6px_14px_rgba(0,0,0,0.55)]'
              }`}
            >
              <span
                className={`pointer-events-none absolute top-0 inset-x-0 h-[3px] ${
                  brakeActive ? 'bg-red-400' : 'bg-red-500/90'
                }`}
              />
              <span className="relative z-10 text-[9px] font-bold tracking-wider text-red-100">
                FREIO
              </span>
              <span className="relative z-10 text-[6.5px] font-bold tracking-widest text-red-300/90">
                DRIFT
              </span>
            </button>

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
              className={`pointer-events-auto relative overflow-hidden flex-1 flex flex-col items-center justify-center rounded-xl bg-[#0B0F14]/88 border font-arcade leading-tight transition-transform duration-75 touch-none select-none active:scale-95 [-webkit-touch-callout:none] ${
                gasActive
                  ? 'scale-95 border-emerald-300 bg-emerald-950/75 text-white shadow-[0_0_14px_rgba(52,211,153,0.45)]'
                  : gasPedalLit
                    ? 'border-emerald-400/50 text-emerald-100 shadow-[0_6px_14px_rgba(0,0,0,0.55)]'
                    : 'border-white/15 text-emerald-100/90 shadow-[0_6px_14px_rgba(0,0,0,0.55)]'
              }`}
            >
              <span
                className={`pointer-events-none absolute top-0 inset-x-0 h-[3px] bg-gradient-to-r from-emerald-400 to-cyan-400 ${
                  gasActive || gasPedalLit ? 'opacity-100' : 'opacity-80'
                }`}
              />
              <span className="relative z-10 text-[10px] font-bold tracking-wider text-emerald-100">
                GÁS
              </span>
              <span className="relative z-10 text-[6.5px] font-bold tracking-widest text-cyan-300/85">
                {autoGas && !gasActive ? 'AUTO' : 'ACCEL'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
