import type { GamepadBrand, PadNavAction } from '@/core/types';

// Standard W3C Gamepad button indices
export const PAD_BTN = {
  A: 0, // Bottom face (A / Cross / B)
  B: 1, // Right face (B / Circle / A)
  X: 2, // Left face (X / Square / Y)
  Y: 3, // Top face (Y / Triangle / X)
  LB: 4, // Left bumper (LB / L1 / L)
  RB: 5, // Right bumper (RB / R1 / R)
  LT: 6, // Left trigger (LT / L2 / ZL)
  RT: 7, // Right trigger (RT / R2 / ZR)
  SELECT: 8, // View / Share / Minus
  START: 9, // Menu / Options / Plus
  L3: 10, // Left stick click
  R3: 11, // Right stick click
  UP: 12, // D-pad up
  DOWN: 13, // D-pad down
  LEFT: 14, // D-pad left
  RIGHT: 15, // D-pad right
} as const;

const NUM_BTNS = 16;
const NAV_INITIAL_DELAY = 0.34;
const NAV_REPEAT_INTERVAL = 0.13;
const STICK_NAV_THRESHOLD = 0.55;

type GamepadSource = () => (Gamepad | null)[];

export function detectGamepadBrand(id: string): GamepadBrand {
  const s = id.toLowerCase();
  if (
    s.includes('dualsense') ||
    s.includes('dualshock') ||
    s.includes('playstation') ||
    s.includes('054c') ||
    /\bps[345]\b/.test(s)
  ) {
    return 'playstation';
  }
  if (
    s.includes('nintendo') ||
    s.includes('switch') ||
    s.includes('pro controller') ||
    s.includes('joy-con') ||
    s.includes('057e')
  ) {
    return 'nintendo';
  }
  return 'xbox';
}

export function formatGamepadLabel(id: string, brand: GamepadBrand): string {
  const s = id.toLowerCase();
  if (s.includes('dualsense')) return 'DualSense';
  if (s.includes('dualshock')) return 'DualShock 4';
  if (brand === 'playstation') return 'PlayStation Pad';
  if (s.includes('pro controller')) return 'Switch Pro';
  if (brand === 'nintendo') return 'Switch Pad';
  if (s.includes('xbox') || s.includes('xinput') || s.includes('045e')) return 'Xbox Controller';
  if (s.includes('8bitdo')) return '8BitDo Pad';
  return 'Gamepad';
}

export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone: number,
  curve = 1.0
): { x: number; y: number; mag: number } {
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) {
    return { x: 0, y: 0, mag: 0 };
  }
  const dz = Math.max(0.04, Math.min(0.45, deadzone));
  const len = Math.hypot(rawX, rawY);
  if (len <= dz) {
    return { x: 0, y: 0, mag: 0 };
  }
  const norm = Math.min(1, (len - dz) / (1 - dz));
  const shaped = curve === 1.0 ? norm : Math.pow(norm, curve);
  const scale = shaped / len;
  return { x: rawX * scale, y: rawY * scale, mag: shaped };
}

interface NavRepeatState {
  dir: 'up' | 'down' | 'left' | 'right' | null;
  timer: number;
}

export class GamepadManager {
  public connected = false;
  public brand: GamepadBrand = 'xbox';
  public label = '';
  public activeIndex = -1;
  public deadzone = 0.16;
  public rumbleEnabled = true;

  // Processed stick outputs (-1..1)
  public leftX = 0;
  public leftY = 0;
  public leftMag = 0;
  public rightX = 0;
  public rightY = 0;
  public rightMag = 0;
  public ltValue = 0;
  public rtValue = 0;
  public hadInputThisFrame = false;

  private readonly held = new Uint8Array(NUM_BTNS);
  private readonly pressed = new Uint8Array(NUM_BTNS);
  private readonly released = new Uint8Array(NUM_BTNS);
  private readonly source: GamepadSource;
  private readonly navRepeat: NavRepeatState = { dir: null, timer: 0 };
  private onConnectionChange: ((connected: boolean, label: string, brand: GamepadBrand) => void) | null = null;
  private lastPadRef: Gamepad | null = null;

  constructor(source?: GamepadSource) {
    this.source =
      source ??
      (() => {
        if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
          try {
            return Array.from(navigator.getGamepads());
          } catch {
            return [];
          }
        }
        return [];
      });
  }

  public setConnectionListener(
    cb: ((connected: boolean, label: string, brand: GamepadBrand) => void) | null
  ): void {
    this.onConnectionChange = cb;
  }

  public isHeld(btn: number): boolean {
    return btn >= 0 && btn < NUM_BTNS && this.held[btn] === 1;
  }

  public justPressed(btn: number): boolean {
    return btn >= 0 && btn < NUM_BTNS && this.pressed[btn] === 1;
  }

  public justReleased(btn: number): boolean {
    return btn >= 0 && btn < NUM_BTNS && this.released[btn] === 1;
  }

  private static isUsablePad(p: Gamepad | null | undefined): p is Gamepad {
    return !!p && p.connected && (p.buttons.length >= 8 || p.axes.length >= 2);
  }

  private static padHasActivity(p: Gamepad): boolean {
    for (let i = 0; i < Math.min(16, p.buttons.length); i++) {
      const b = p.buttons[i];
      if (b && (b.pressed || b.value > 0.35)) return true;
    }
    for (let i = 0; i < Math.min(4, p.axes.length); i++) {
      if (Math.abs(p.axes[i] ?? 0) > 0.28) return true;
    }
    return false;
  }

  /**
   * Polls the active gamepad once per animation frame and updates button edges & stick vectors.
   */
  public poll(): void {
    this.pressed.fill(0);
    this.released.fill(0);
    this.hadInputThisFrame = false;

    const pads = this.source();
    let pad: Gamepad | null = null;

    // Prefer a connected pad that is actively receiving input (handles Android/iOS multi-slot Bluetooth pads)
    for (let i = 0; i < pads.length; i++) {
      const candidate = pads[i];
      if (GamepadManager.isUsablePad(candidate) && GamepadManager.padHasActivity(candidate)) {
        pad = candidate;
        break;
      }
    }

    // Otherwise keep the previously active usable slot, or pick the first usable connected pad
    if (!pad && this.activeIndex >= 0 && this.activeIndex < pads.length) {
      const candidate = pads[this.activeIndex];
      if (GamepadManager.isUsablePad(candidate)) pad = candidate;
    }
    if (!pad) {
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (GamepadManager.isUsablePad(p)) {
          pad = p;
          break;
        }
      }
    }

    if (!pad) {
      const wasConnected = this.connected;
      const prevLabel = this.label;
      const prevBrand = this.brand;
      this.connected = false;
      this.activeIndex = -1;
      this.lastPadRef = null;
      this.leftX = 0;
      this.leftY = 0;
      this.leftMag = 0;
      this.rightX = 0;
      this.rightY = 0;
      this.rightMag = 0;
      this.ltValue = 0;
      this.rtValue = 0;
      this.held.fill(0);
      this.navRepeat.dir = null;
      this.navRepeat.timer = 0;
      if (wasConnected) {
        this.onConnectionChange?.(false, prevLabel, prevBrand);
      }
      return;
    }

    const newlyConnected = !this.connected || this.activeIndex !== pad.index;
    this.connected = true;
    this.activeIndex = pad.index;
    this.lastPadRef = pad;
    this.brand = detectGamepadBrand(pad.id || '');
    this.label = formatGamepadLabel(pad.id || '', this.brand);

    if (newlyConnected) {
      this.onConnectionChange?.(true, this.label, this.brand);
    }

    // Read analog sticks with radial deadzone & response curve
    const ax0 = pad.axes[0] ?? 0;
    const ax1 = pad.axes[1] ?? 0;
    const ax2 = pad.axes[2] ?? 0;
    const ax3 = pad.axes[3] ?? 0;

    const left = applyRadialDeadzone(ax0, ax1, this.deadzone, 1.15);
    const right = applyRadialDeadzone(ax2, ax3, this.deadzone, 1.32);
    this.leftX = left.x;
    this.leftY = left.y;
    this.leftMag = left.mag;
    this.rightX = right.x;
    this.rightY = right.y;
    this.rightMag = right.mag;

    if (left.mag > 0.05 || right.mag > 0.05) {
      this.hadInputThisFrame = true;
    }

    // Read buttons with analog trigger hysteresis
    const btns = pad.buttons;
    this.ltValue = btns[PAD_BTN.LT]?.value ?? 0;
    this.rtValue = btns[PAD_BTN.RT]?.value ?? 0;

    for (let i = 0; i < NUM_BTNS; i++) {
      const b = btns[i];
      const wasDown = this.held[i] === 1;
      let isDown = false;
      if (b) {
        if (i === PAD_BTN.LT || i === PAD_BTN.RT) {
          const thresh = wasDown ? 0.2 : 0.36;
          isDown = b.value >= thresh || (b.pressed && b.value === 0);
        } else {
          isDown = b.pressed || b.value >= 0.5;
        }
      }

      // Android/mobile non-standard Bluetooth controllers often map D-pad to axes[9] HAT switch
      if (
        !isDown &&
        pad.mapping !== 'standard' &&
        i >= PAD_BTN.UP &&
        i <= PAD_BTN.RIGHT &&
        pad.axes.length >= 10
      ) {
        const hat = pad.axes[9];
        if (Number.isFinite(hat) && hat >= -1.05 && hat <= 1.05) {
          if (i === PAD_BTN.UP) isDown = hat <= -0.65 || hat >= 0.9;
          else if (i === PAD_BTN.RIGHT) isDown = hat >= -0.8 && hat <= -0.1;
          else if (i === PAD_BTN.DOWN) isDown = hat >= -0.2 && hat <= 0.5;
          else if (i === PAD_BTN.LEFT) isDown = hat >= 0.4 && hat <= 1.05;
        }
      }

      if (isDown && !wasDown) {
        this.pressed[i] = 1;
        this.hadInputThisFrame = true;
      } else if (!isDown && wasDown) {
        this.released[i] = 1;
        this.hadInputThisFrame = true;
      }
      this.held[i] = isDown ? 1 : 0;
    }
  }

  /**
   * Produces discrete navigation actions for menus, drawers, and the Sandbox parts rack
   * (with comfortable hold-to-repeat on D-pad and left stick).
   */
  public consumeMenuNav(dtSec: number): PadNavAction[] {
    const out: PadNavAction[] = [];
    if (!this.connected) {
      this.navRepeat.dir = null;
      this.navRepeat.timer = 0;
      return out;
    }

    // Determine dominant directional input from D-pad or left stick
    let dir: 'up' | 'down' | 'left' | 'right' | null = null;
    if (this.isHeld(PAD_BTN.UP)) dir = 'up';
    else if (this.isHeld(PAD_BTN.DOWN)) dir = 'down';
    else if (this.isHeld(PAD_BTN.LEFT)) dir = 'left';
    else if (this.isHeld(PAD_BTN.RIGHT)) dir = 'right';
    else if (Math.abs(this.leftX) >= STICK_NAV_THRESHOLD || Math.abs(this.leftY) >= STICK_NAV_THRESHOLD) {
      if (Math.abs(this.leftX) > Math.abs(this.leftY)) {
        dir = this.leftX < 0 ? 'left' : 'right';
      } else {
        dir = this.leftY < 0 ? 'up' : 'down';
      }
    }

    if (dir === null) {
      this.navRepeat.dir = null;
      this.navRepeat.timer = 0;
    } else if (dir !== this.navRepeat.dir) {
      this.navRepeat.dir = dir;
      this.navRepeat.timer = NAV_INITIAL_DELAY;
      out.push(dir);
    } else {
      this.navRepeat.timer -= dtSec;
      if (this.navRepeat.timer <= 0) {
        this.navRepeat.timer = NAV_REPEAT_INTERVAL;
        out.push(dir);
      }
    }

    if (this.justPressed(PAD_BTN.A)) out.push('confirm');
    if (this.justPressed(PAD_BTN.B)) out.push('cancel');
    if (this.justPressed(PAD_BTN.X)) out.push('x');
    if (this.justPressed(PAD_BTN.Y)) out.push('y');
    if (this.justPressed(PAD_BTN.LB)) out.push('lb');
    if (this.justPressed(PAD_BTN.RB)) out.push('rb');
    if (this.justPressed(PAD_BTN.START)) out.push('start');
    if (this.justPressed(PAD_BTN.SELECT)) out.push('select');

    return out;
  }

  /**
   * Fires dual-rumble controller vibration when supported and enabled.
   */
  public rumble(durationMs: number, weakMagnitude: number, strongMagnitude: number): void {
    if (!this.rumbleEnabled || !this.connected || !this.lastPadRef) return;
    const pad = this.lastPadRef as Gamepad & {
      vibrationActuator?: {
        playEffect?: (
          type: 'dual-rumble',
          params: {
            duration: number;
            startDelay?: number;
            weakMagnitude: number;
            strongMagnitude: number;
          }
        ) => Promise<unknown>;
      };
      hapticActuators?: { pulse?: (value: number, duration: number) => Promise<unknown> }[];
    };
    const weak = Math.max(0, Math.min(1, weakMagnitude));
    const strong = Math.max(0, Math.min(1, strongMagnitude));
    const dur = Math.max(15, Math.min(800, Math.round(durationMs)));
    try {
      if (pad.vibrationActuator && typeof pad.vibrationActuator.playEffect === 'function') {
        void pad.vibrationActuator
          .playEffect('dual-rumble', {
            duration: dur,
            startDelay: 0,
            weakMagnitude: weak,
            strongMagnitude: strong,
          })
          .catch(() => {});
      } else if (pad.hapticActuators && typeof pad.hapticActuators[0]?.pulse === 'function') {
        void pad.hapticActuators[0].pulse(Math.max(weak, strong), dur).catch(() => {});
      }
    } catch {
      // Ignore browser haptic errors
    }
  }
}
