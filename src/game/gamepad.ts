export interface GamepadButtonLike {
  pressed: boolean;
  value?: number;
}

export interface GamepadLike {
  connected?: boolean;
  axes: readonly number[];
  buttons: readonly GamepadButtonLike[];
}

export interface GamepadMappedControls {
  connected: boolean;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  accelerate: boolean;
  brake: boolean;
  shift: boolean;
  nitro: boolean;
  pause: boolean;
  confirm: boolean;
  back: boolean;
}

function isBtnPressed(btn: GamepadButtonLike | undefined, threshold = 0.2): boolean {
  if (!btn) return false;
  return Boolean(btn.pressed) || (typeof btn.value === 'number' && btn.value > threshold);
}

/**
 * Maps a standard HTML5 Gamepad (including GameSir Galileo, Xbox, PlayStation, Backbone)
 * to APEX '96 arcade controls:
 * - Left Stick X (axis 0) or D-Pad Left/Right (buttons 14/15): Steer / Menu horizontal
 * - Left Stick Y (axis 1) or D-Pad Up/Down (buttons 12/13): Menu vertical
 * - R2 (button 7) or A (button 0): Accelerate
 * - L2 (button 6) or B (button 1): Brake / Menu Back
 * - X (button 2) or L1 (button 4): Gear Shift (LO/HI)
 * - Y (button 3) or R1 (button 5): Nitro (NOS)
 * - Start (button 9) / A (button 0): Pause / Confirm
 */
export function mapGamepadToControls(gp: GamepadLike | null | undefined): GamepadMappedControls {
  if (!gp || gp.connected === false) {
    return {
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
  }

  const axisX = gp.axes[0] ?? 0;
  const axisY = gp.axes[1] ?? 0;
  const dpadUp = isBtnPressed(gp.buttons[12], 0.5);
  const dpadDown = isBtnPressed(gp.buttons[13], 0.5);
  const dpadLeft = isBtnPressed(gp.buttons[14], 0.5);
  const dpadRight = isBtnPressed(gp.buttons[15], 0.5);

  const left = axisX < -0.25 || dpadLeft;
  const right = axisX > 0.25 || dpadRight;
  const up = axisY < -0.35 || dpadUp;
  const down = axisY > 0.35 || dpadDown;

  const btnA = isBtnPressed(gp.buttons[0], 0.5);
  const btnB = isBtnPressed(gp.buttons[1], 0.5);
  const btnX = isBtnPressed(gp.buttons[2], 0.5);
  const btnY = isBtnPressed(gp.buttons[3], 0.5);
  const btnL1 = isBtnPressed(gp.buttons[4], 0.5);
  const btnR1 = isBtnPressed(gp.buttons[5], 0.5);
  const btnL2 = isBtnPressed(gp.buttons[6], 0.2);
  const btnR2 = isBtnPressed(gp.buttons[7], 0.2);
  const btnStart = isBtnPressed(gp.buttons[9], 0.5);

  return {
    connected: true,
    left,
    right,
    up,
    down,
    accelerate: btnR2 || btnA,
    brake: btnL2 || btnB,
    shift: btnX || btnL1,
    nitro: btnY || btnR1,
    pause: btnStart,
    confirm: btnA || btnStart,
    back: btnB,
  };
}

export function pollFirstConnectedGamepad(): GamepadMappedControls {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return mapGamepadToControls(null);
  }
  try {
    const pads = navigator.getGamepads();
    if (!pads) return mapGamepadToControls(null);
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected) {
        return mapGamepadToControls(gp);
      }
    }
  } catch {
    // Ignore restricted environments
  }
  return mapGamepadToControls(null);
}
