import { InputState } from './types';

export type SteerSensitivity = 'soft' | 'standard' | 'agile';

export type TouchControlAction = 'steer' | 'brake' | 'accelerate' | 'nitro' | 'shift' | 'jammer';

export const STEER_SENSITIVITY_ORDER: readonly SteerSensitivity[] = ['soft', 'standard', 'agile'];

export const STEER_SENSITIVITY_MULTIPLIERS: Record<SteerSensitivity, number> = {
  soft: 0.84,
  standard: 1.0,
  agile: 1.22,
};

export const STEER_SENSITIVITY_LABELS: Record<SteerSensitivity, string> = {
  soft: 'SUAVE',
  standard: 'PADRÃO',
  agile: 'ÁGIL',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function getSteerSensitivityMultiplier(level: SteerSensitivity = 'standard'): number {
  return STEER_SENSITIVITY_MULTIPLIERS[level] ?? 1.0;
}

export function getSteerSensitivityLabel(level: SteerSensitivity = 'standard'): string {
  return STEER_SENSITIVITY_LABELS[level] ?? 'PADRÃO';
}

export function cycleSteerSensitivity(current: SteerSensitivity): SteerSensitivity {
  const idx = STEER_SENSITIVITY_ORDER.indexOf(current);
  return STEER_SENSITIVITY_ORDER[(idx + 1) % STEER_SENSITIVITY_ORDER.length];
}

export function isValidSteerSensitivity(value: unknown): value is SteerSensitivity {
  return value === 'soft' || value === 'standard' || value === 'agile';
}

/**
 * Maps a touch X coordinate inside the split `< ESQ | > DIR` pad directly to `-1` (left) or `+1` (right)
 * on Frame 1 with zero deadzone and seamless thumb sliding across the center divider.
 */
export function computeDigitalSlideSteer(
  clientX: number,
  rectLeft: number,
  rectWidth: number
): -1 | 0 | 1 {
  if (!Number.isFinite(rectWidth) || rectWidth <= 0 || !Number.isFinite(clientX)) {
    return 0;
  }
  const midX = rectLeft + rectWidth * 0.5;
  return clientX < midX ? -1 : 1;
}

/**
 * Unified Frame-1 steer axis resolver for keyboard/gamepad (`left`/`right` digital `-1/0/+1`)
 * and direct touch steering (`steerAxis` `-1/0/+1`).
 */
export function resolveSteerAxis(
  input: Pick<InputState, 'left' | 'right'> & Partial<Pick<InputState, 'steerAxis'>>
): number {
  const digital = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (digital !== 0) return digital;
  if (typeof input.steerAxis === 'number' && Number.isFinite(input.steerAxis) && input.steerAxis !== 0) {
    return clamp(input.steerAxis, -1, 1);
  }
  return 0;
}

export interface MultiTouchTracker {
  pointers: Map<number, TouchControlAction>;
}

/**
 * Creates an independent multi-touch pointer tracker keyed by `pointerId`.
 * Guarantees simultaneous steering + nitro + brake/shift/jammer without sticky buttons.
 */
export function createMultiTouchTracker(): MultiTouchTracker {
  return {
    pointers: new Map<number, TouchControlAction>(),
  };
}

export function pressTouchPointer(
  tracker: MultiTouchTracker,
  pointerId: number,
  action: TouchControlAction
): void {
  tracker.pointers.set(pointerId, action);
}

export function releaseTouchPointer(
  tracker: MultiTouchTracker,
  pointerId: number
): TouchControlAction | null {
  const prev = tracker.pointers.get(pointerId) ?? null;
  if (prev !== null) {
    tracker.pointers.delete(pointerId);
  }
  return prev;
}

export function hasActiveTouchAction(
  tracker: MultiTouchTracker,
  action: TouchControlAction
): boolean {
  for (const act of tracker.pointers.values()) {
    if (act === action) return true;
  }
  return false;
}

export function getActivePointerIdForAction(
  tracker: MultiTouchTracker,
  action: TouchControlAction
): number | null {
  for (const [pid, act] of tracker.pointers.entries()) {
    if (act === action) return pid;
  }
  return null;
}

export function clearMultiTouchTracker(tracker: MultiTouchTracker): void {
  tracker.pointers.clear();
}

/**
 * Silent-fallback micro-haptic pulse (default 8ms) for touch action confirmation.
 */
export function triggerMicroHaptic(enabled: boolean, durationMs = 8): void {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Silent fallback when vibration API is blocked or unavailable
  }
}
