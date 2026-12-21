// On-screen touch controller (not in the original): a floating virtual joystick on the left half
// of the screen and action buttons on the right, for phones and tablets. Shown only while a match
// is running on a touch device (see src/game/hid/controllers.ts).
//
// Every action button drives the same pair of button functions the keyboard keys do (attacking
// function with the ball, defending function without it), so the gameplay code sees a normal HID
// and decides, like for the keyboard, which of the two applies. The buttons show the action that
// applies right now: a match add-on (src/app/addons/touchcontext.ts) works out whether the touch
// player is on the ball (the same test the human controller uses) and calls SetContext().
//
// Phone details: the stick appears where the thumb lands and follows it when it drifts past the
// rim; the buttons keep clear of notches and the home indicator (safe-area insets) and have a
// slightly larger invisible hit area; shots and tackles give a short vibration where supported;
// pinch-zoom and the iOS magnifier/callout are suppressed while the controls are up; in portrait a
// gentle hint suggests turning the phone (the camera sees much more of the pitch in landscape).

import { Vector3 } from '../../engine/base/math/vector3';
import { e_ButtonFunction, e_HIDeviceType, type IHIDevice } from './ihidevice';
import '../../ui/hud.css';

const F = e_ButtonFunction;

/** which set of actions the buttons show: with the ball (attack) or without it (defend) */
export type TouchContext = 'attack' | 'defend';

export type TouchIcon = 'pass' | 'through' | 'cross' | 'shoot' | 'sprint' | 'switch' | 'press' | 'tackle' | 'teampress' | 'keeper';

export interface TouchAction {
  label: string;
  icon: TouchIcon;
  function: e_ButtonFunction;
}

/** one on-screen button: what it does with the ball and without it */
export interface TouchButton {
  id: string;
  /** larger primary buttons */
  big?: boolean;
  attack: TouchAction;
  defend: TouchAction;
}

/**
 * The buttons (laid out by .touch-buttons' grid areas in hud.css). The two big ones are the most
 * used actions in both situations: pass / shoot with the ball, press / tackle without it.
 */
export const touchButtons: readonly TouchButton[] = [
  {
    id: 'shot',
    big: true,
    attack: { label: 'Shoot', icon: 'shoot', function: F.e_ButtonFunction_Shot },
    defend: { label: 'Tackle', icon: 'tackle', function: F.e_ButtonFunction_Sliding },
  },
  {
    id: 'pass',
    big: true,
    attack: { label: 'Pass', icon: 'pass', function: F.e_ButtonFunction_ShortPass },
    defend: { label: 'Press', icon: 'press', function: F.e_ButtonFunction_Pressure },
  },
  {
    id: 'through',
    attack: { label: 'Through', icon: 'through', function: F.e_ButtonFunction_LongPass },
    defend: { label: 'Keeper', icon: 'keeper', function: F.e_ButtonFunction_KeeperRush },
  },
  {
    id: 'lob',
    attack: { label: 'Cross', icon: 'cross', function: F.e_ButtonFunction_HighPass },
    defend: { label: 'Team press', icon: 'teampress', function: F.e_ButtonFunction_TeamPressure },
  },
  {
    id: 'sprint',
    attack: { label: 'Sprint', icon: 'sprint', function: F.e_ButtonFunction_Sprint },
    defend: { label: 'Sprint', icon: 'sprint', function: F.e_ButtonFunction_Sprint },
  },
  {
    id: 'switch',
    attack: { label: 'Switch', icon: 'switch', function: F.e_ButtonFunction_Switch },
    defend: { label: 'Switch', icon: 'switch', function: F.e_ButtonFunction_Switch },
  },
];

export interface TouchButtonDef {
  /** the button (see touchButtons) */
  id: string;
  /** the action's label */
  label: string;
  /** the button functions the label stands for */
  functions: e_ButtonFunction[];
  /** when the button shows this label */
  context: TouchContext | 'both';
  /** larger primary buttons */
  big?: boolean;
}

/**
 * Every action with the button it is on, for labels in help and tutorials:
 * `touchButtonLayout.find((b) => b.functions.includes(f))` gives the button and the label it shows
 * when f applies (e.g. Sliding -> the 'shot' button, "Tackle").
 */
export const touchButtonLayout: readonly TouchButtonDef[] = touchButtons.flatMap((b): TouchButtonDef[] =>
  b.attack.function === b.defend.function
    ? [{ id: b.id, label: b.attack.label, functions: [b.attack.function], context: 'both', big: b.big }]
    : [
        { id: b.id, label: b.attack.label, functions: [b.attack.function], context: 'attack', big: b.big },
        { id: b.id, label: b.defend.label, functions: [b.defend.function], context: 'defend', big: b.big },
      ],
);

/** the button and label for a button function (null if no button has it) */
export function TouchLabelForFunction(f: e_ButtonFunction): TouchButtonDef | null {
  return touchButtonLayout.find((b) => b.functions.includes(f)) ?? null;
}

/** 24x24 stroke icons (currentColor) */
const ICON_PATHS: Readonly<Record<TouchIcon, string>> = {
  pass: '<path d="M4 12h14M13 7l5 5-5 5"/>',
  through: '<path d="M4 19L18 5M11 5h7v7"/><path d="M4 9v.01M9 19h.01" stroke-width="3"/>',
  cross: '<path d="M3 18c3-11 13-13 18-6"/><path d="M21 12l-5 .5M21 12l-1.5-4.8"/>',
  shoot: '<path d="M3 20V6h18v14"/><path d="M7 6v14M17 6v14M3 13h18" stroke-opacity=".35"/><circle cx="12" cy="16.5" r="2.6"/>',
  sprint: '<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>',
  switch: '<path d="M4 11a8 8 0 0 1 14.5-4.5M19 3v4h-4M20 13a8 8 0 0 1-14.5 4.5M5 21v-4h4"/>',
  press: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  tackle: '<path d="M3 17h10l7-6"/><circle cx="18.5" cy="6" r="2.5"/><path d="M3 21h18" stroke-opacity=".35"/>',
  teampress: '<circle cx="5.5" cy="7" r="2"/><circle cx="12" cy="7" r="2"/><circle cx="18.5" cy="7" r="2"/><path d="M4 17h15M15 13.5l4 3.5-4 3.5"/>',
  keeper: '<path d="M4 4v16"/><path d="M8 12h11M15 8l4 4-4 4"/>',
};

function IconSVG(icon: TouchIcon): string {
  return `<svg class="touch-button-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[icon]}</svg>`;
}

/** fraction of the joystick radius below which the stick counts as centered */
const touchStickDeadzone = 0.25;
/** the stick base follows the thumb once it drifts this far past the rim (fraction of the radius) */
const touchStickFollow = 1.15;

const buttonFunctionCount = e_ButtonFunction.e_ButtonFunction_Size;

// ----- haptics

export type HapticKind = 'shot' | 'tackle' | 'goal';

const HAPTIC_PATTERNS: Readonly<Record<HapticKind, number | number[]>> = {
  shot: 18,
  tackle: 28,
  goal: [40, 60, 40, 60, 90],
};

/** a short vibration (Android browsers; a no-op where navigator.vibrate is missing, e.g. iOS Safari) */
export function TouchHaptic(kind: HapticKind): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  try {
    return navigator.vibrate(HAPTIC_PATTERNS[kind]);
  } catch {
    return false;
  }
}

// ----- context

/** what the human controller looks at to choose between ball actions and defending actions */
export interface TouchContextView {
  /** the touch player is the match's designated possession player */
  designated: boolean;
  /** time the touch player needs to reach the ball, ms */
  time_ms: number;
  /** time the quickest opponent needs, ms */
  oppTime_ms: number;
  /** ball height, m */
  ballHeight: number;
}

/**
 * attack or defend, the way HumanController.Process picks the button functions (without the extra
 * weight of the buttons being held): possessionContext = (oppTime + 200) / (time + 200) - 1, 1 for
 * the designated possession player, +0.2 for a high ball; ball actions when it is >= 0.
 */
export function TouchActionContext(view: TouchContextView): TouchContext {
  if (view.designated) return 'attack';
  let possession = (view.oppTime_ms + 200) / (view.time_ms + 200) - 1;
  if (view.ballHeight > 1.5) possession += 0.2;
  return possession >= 0 ? 'attack' : 'defend';
}

/** true on phones/tablets (coarse pointer with touch support) */
export function IsTouchDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const hasTouch = 'ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0;
  const coarse = typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)').matches : true;
  return hasTouch && coarse;
}

/** how many times per page session the portrait hint shows */
const ROTATE_HINT_MAX = 3;
const ROTATE_HINT_MS = 7000;
let rotateHintsShown = 0;

interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export class HIDTouch implements IHIDevice {
  // PORT: reports as a keyboard so the gameplay code gives it the same full pass/shot direction
  // assistance it gives digital keyboard input (humancontroller, AI_GetPass).
  protected deviceType = e_HIDeviceType.e_HIDeviceType_Keyboard;
  protected identifier = 'touch';

  protected functionButtonState: boolean[] = new Array<boolean>(buttonFunctionCount).fill(false);
  protected previousFunctionButtonState: boolean[] = new Array<boolean>(buttonFunctionCount).fill(false);
  /** live state from the pointer handlers */
  protected held = new Array<number>(buttonFunctionCount).fill(0);
  /** pressed since the last Process() (so taps shorter than a game step are not lost) */
  protected latched = new Array<boolean>(buttonFunctionCount).fill(false);

  protected stick = new Vector3(0);
  protected stickPointer: number | null = null;
  protected stickOrigin = { x: 0, y: 0 };
  protected stickRadius = 64;
  protected stickBounds = { left: 0, top: 0, right: 0, bottom: 0 };

  protected context: TouchContext = 'attack';
  protected root: HTMLElement | null = null;
  protected stickZone: HTMLElement | null = null;
  protected stickBase: HTMLElement | null = null;
  protected stickKnob: HTMLElement | null = null;
  protected safeProbe: HTMLElement | null = null;
  protected rotateHint: HTMLElement | null = null;
  protected rotateHintTimer: ReturnType<typeof setTimeout> | null = null;
  protected buttonElements = new Map<string, HTMLElement>();
  protected buttonPointers = new Map<number, TouchButton>();
  protected listening = false;
  protected portraitQuery: MediaQueryList | null = null;

  constructor(protected container: HTMLElement | null = null) {}

  LoadConfig(): void {}

  SaveConfig(): void {}

  /** creates the DOM (lazily, on first Show) */
  protected Build(): void {
    if (this.root || typeof document === 'undefined') return;
    const root = document.createElement('div');
    root.className = 'touch-controls';
    root.dataset.context = this.context;
    root.hidden = true;

    // reads env(safe-area-inset-*) as pixels (env() can't be read from script directly)
    const probe = document.createElement('div');
    probe.className = 'touch-safe-probe';
    root.appendChild(probe);

    const stickZone = document.createElement('div');
    stickZone.className = 'touch-stick-zone';
    const base = document.createElement('div');
    base.className = 'touch-stick-base';
    const knob = document.createElement('div');
    knob.className = 'touch-stick-knob';
    base.appendChild(knob);
    stickZone.appendChild(base);
    root.appendChild(stickZone);

    stickZone.addEventListener('pointerdown', (e) => this.OnStickDown(e, stickZone));
    stickZone.addEventListener('pointermove', (e) => this.OnStickMove(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) stickZone.addEventListener(type, (e) => this.OnStickUp(e));

    const buttons = document.createElement('div');
    buttons.className = 'touch-buttons';
    for (const def of touchButtons) {
      const btn = document.createElement('div');
      btn.className = 'touch-button' + (def.big ? ' touch-button-big' : '');
      btn.dataset.id = def.id;
      btn.setAttribute('role', 'button');
      btn.addEventListener('pointerdown', (e) => this.OnButtonDown(e, btn, def));
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) btn.addEventListener(type, (e) => this.OnButtonUp(e, btn));
      buttons.appendChild(btn);
      this.buttonElements.set(def.id, btn);
    }
    root.appendChild(buttons);

    const hint = document.createElement('div');
    hint.className = 'touch-rotate-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.innerHTML =
      '<svg viewBox="0 0 28 28" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><g class="touch-rotate-phone"><rect x="9" y="4" width="10" height="20" rx="2.2"/><path d="M12.5 20.5h3"/></g><path d="M4 9.5a10.5 10.5 0 0 1 4-5M4 9.5l.2-3.6M4 9.5l3.3-1.2" stroke-opacity=".75"/></svg><span>Turn your phone sideways to see more of the pitch</span>';
    root.appendChild(hint);

    root.addEventListener('contextmenu', (e) => e.preventDefault());

    (this.container ?? document.body).appendChild(root);
    this.root = root;
    this.stickZone = stickZone;
    this.stickBase = base;
    this.stickKnob = knob;
    this.safeProbe = probe;
    this.rotateHint = hint;
    this.RenderLabels();
  }

  Show(): void {
    this.Build();
    if (!this.root) return;
    const wasHidden = this.root.hidden;
    this.root.hidden = false;
    this.Listen(true);
    if (wasHidden) this.MaybeShowRotateHint();
  }

  Hide(): void {
    this.ReleaseAll();
    this.Listen(false);
    this.HideRotateHint();
    if (this.root) this.root.hidden = true;
  }

  IsVisible(): boolean {
    return !!this.root && !this.root.hidden;
  }

  /** removes the DOM */
  Exit(): void {
    this.Hide();
    this.root?.remove();
    this.root = null;
    this.buttonElements.clear();
  }

  // ----- context labels

  /** shows the ball actions ('attack') or the defending actions ('defend') on the buttons */
  SetContext(context: TouchContext): void {
    if (context === this.context) return;
    this.context = context;
    this.RenderLabels();
  }

  GetContext(): TouchContext {
    return this.context;
  }

  /** the action a button currently stands for */
  GetButtonAction(id: string): TouchAction | null {
    const def = touchButtons.find((b) => b.id === id);
    return def ? def[this.context] : null;
  }

  protected RenderLabels(): void {
    if (this.root) this.root.dataset.context = this.context;
    for (const def of touchButtons) {
      const el = this.buttonElements.get(def.id);
      if (!el) continue;
      const action = def[this.context];
      if (el.dataset.action === action.icon) continue;
      el.dataset.action = action.icon;
      el.setAttribute('aria-label', action.label);
      el.innerHTML = `${IconSVG(action.icon)}<span class="touch-button-label">${action.label}</span>`;
    }
  }

  // ----- page behaviour while the controls are up

  protected readonly onGesture = (e: Event): void => {
    // iOS Safari: pinch-zoom gestures (touch-action alone doesn't stop them everywhere)
    e.preventDefault();
  };

  protected readonly onTouchMove = (e: TouchEvent): void => {
    // two-finger moves outside the controls (e.g. over the HUD) must not zoom or scroll the page
    if (e.touches.length > 1 && e.cancelable) e.preventDefault();
  };

  protected readonly onOrientation = (): void => {
    if (this.portraitQuery?.matches) this.MaybeShowRotateHint();
    else this.HideRotateHint();
  };

  protected Listen(on: boolean): void {
    if (on === this.listening || typeof document === 'undefined') return;
    this.listening = on;
    if (on) {
      document.addEventListener('gesturestart', this.onGesture, { passive: false });
      document.addEventListener('touchmove', this.onTouchMove, { passive: false });
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        this.portraitQuery = window.matchMedia('(orientation: portrait)');
        this.portraitQuery.addEventListener?.('change', this.onOrientation);
      }
    } else {
      document.removeEventListener('gesturestart', this.onGesture);
      document.removeEventListener('touchmove', this.onTouchMove);
      this.portraitQuery?.removeEventListener?.('change', this.onOrientation);
      this.portraitQuery = null;
    }
  }

  // ----- portrait hint

  protected MaybeShowRotateHint(): void {
    const hint = this.rotateHint;
    if (!hint || rotateHintsShown >= ROTATE_HINT_MAX) return;
    const portrait = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(orientation: portrait)').matches;
    if (!portrait) return;
    rotateHintsShown++;
    hint.classList.add('is-shown');
    if (this.rotateHintTimer) clearTimeout(this.rotateHintTimer);
    this.rotateHintTimer = setTimeout(() => this.HideRotateHint(), ROTATE_HINT_MS);
  }

  protected HideRotateHint(): void {
    if (this.rotateHintTimer) clearTimeout(this.rotateHintTimer);
    this.rotateHintTimer = null;
    this.rotateHint?.classList.remove('is-shown');
  }

  protected ReleaseAll(): void {
    this.held.fill(0);
    this.stick = new Vector3(0);
    this.stickPointer = null;
    this.buttonPointers.clear();
    this.UpdateKnob(0, 0);
    this.RestStick();
    this.root?.querySelectorAll('.touch-button.active').forEach((el) => el.classList.remove('active'));
  }

  // ----- joystick

  /** safe-area insets in px (notch, rounded corners, home indicator) */
  protected SafeInsets(): Insets {
    const probe = this.safeProbe;
    if (!probe || typeof getComputedStyle !== 'function') return { top: 0, right: 0, bottom: 0, left: 0 };
    const cs = getComputedStyle(probe);
    const px = (v: string): number => parseFloat(v) || 0;
    return { top: px(cs.paddingTop), right: px(cs.paddingRight), bottom: px(cs.paddingBottom), left: px(cs.paddingLeft) };
  }

  protected OnStickDown(e: PointerEvent, zone: HTMLElement): void {
    if (this.stickPointer !== null) return;
    e.preventDefault();
    this.stickPointer = e.pointerId;
    try {
      zone.setPointerCapture(e.pointerId);
    } catch {
      // not capturable (synthetic event)
    }
    const zoneRect = zone.getBoundingClientRect();
    const baseSize = this.stickBase?.offsetWidth || 128;
    this.stickRadius = baseSize * 0.5;
    // the base must stay on screen and clear of the notch / home indicator
    const insets = this.SafeInsets();
    const r = this.stickRadius;
    this.stickBounds = {
      left: zoneRect.left + Math.max(r, insets.left + r),
      top: zoneRect.top + r,
      right: zoneRect.right - r,
      bottom: zoneRect.bottom - Math.max(r, insets.bottom + r),
    };
    // floating stick: the base centers on the touch point (kept inside the bounds)
    this.PlaceBase(e.clientX, e.clientY);
    this.stickBase?.classList.add('active');
    this.OnStickMove(e);
  }

  protected PlaceBase(x: number, y: number): void {
    const b = this.stickBounds;
    const cx = b.right >= b.left ? Math.min(Math.max(x, b.left), b.right) : (b.left + b.right) / 2;
    const cy = b.bottom >= b.top ? Math.min(Math.max(y, b.top), b.bottom) : (b.top + b.bottom) / 2;
    this.stickOrigin = { x: cx, y: cy };
    const zoneRect = this.stickZone?.getBoundingClientRect();
    if (this.stickBase && zoneRect) {
      this.stickBase.style.left = `${cx - zoneRect.left}px`;
      this.stickBase.style.top = `${cy - zoneRect.top}px`;
    }
  }

  protected OnStickMove(e: PointerEvent): void {
    if (e.pointerId !== this.stickPointer) return;
    e.preventDefault();
    let dx = (e.clientX - this.stickOrigin.x) / this.stickRadius;
    let dy = (e.clientY - this.stickOrigin.y) / this.stickRadius;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length > touchStickFollow) {
      // the thumb drifted past the rim: drag the base along so turning back is immediate
      const pull = (length - 1) / length;
      this.PlaceBase(this.stickOrigin.x + dx * pull * this.stickRadius, this.stickOrigin.y + dy * pull * this.stickRadius);
      dx = (e.clientX - this.stickOrigin.x) / this.stickRadius;
      dy = (e.clientY - this.stickOrigin.y) / this.stickRadius;
    }
    // screen y grows downwards, game "up" is +y
    this.SetStick(dx, -dy);
  }

  protected OnStickUp(e: PointerEvent): void {
    if (e.pointerId !== this.stickPointer) return;
    this.stickPointer = null;
    this.SetStick(0, 0);
    this.RestStick();
  }

  /** back to the resting place (the CSS position) */
  protected RestStick(): void {
    const base = this.stickBase;
    if (!base) return;
    base.classList.remove('active');
    base.style.left = '';
    base.style.top = '';
  }

  /** sets the stick deflection (-1 .. 1 per axis, +y = up); also used by tests */
  SetStick(x: number, y: number): void {
    let v = new Vector3(x, y, 0);
    if (v.GetLength() > 1) v = v.GetNormalized(0);
    this.stick = v;
    this.UpdateKnob(v.coords[0], v.coords[1]);
  }

  protected UpdateKnob(x: number, y: number): void {
    if (this.stickKnob) this.stickKnob.style.transform = `translate(calc(-50% + ${x * this.stickRadius}px), calc(-50% + ${-y * this.stickRadius}px))`;
  }

  // ----- buttons

  protected OnButtonDown(e: PointerEvent, el: HTMLElement, def: TouchButton): void {
    e.preventDefault();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // not capturable (synthetic event)
    }
    if (this.buttonPointers.has(e.pointerId)) return;
    this.buttonPointers.set(e.pointerId, def);
    this.PressFunctions(this.ButtonFunctions(def), true);
    el.classList.add('active');
    if (def.id === 'shot') TouchHaptic(this.context === 'attack' ? 'shot' : 'tackle');
  }

  protected OnButtonUp(e: PointerEvent, el: HTMLElement): void {
    const def = this.buttonPointers.get(e.pointerId);
    if (!def) return;
    this.buttonPointers.delete(e.pointerId);
    this.PressFunctions(this.ButtonFunctions(def), false);
    if (![...this.buttonPointers.values()].includes(def)) el.classList.remove('active');
  }

  /** a button always presses both its functions: the human controller picks the one that applies */
  protected ButtonFunctions(def: TouchButton): e_ButtonFunction[] {
    return def.attack.function === def.defend.function ? [def.attack.function] : [def.attack.function, def.defend.function];
  }

  /** presses/releases a set of button functions (reference counted); also used by tests */
  PressFunctions(functions: readonly e_ButtonFunction[], down: boolean): void {
    for (const f of functions) {
      if (down) {
        this.held[f]++;
        this.latched[f] = true;
      } else {
        this.held[f] = Math.max(0, this.held[f] - 1);
      }
    }
  }

  /** presses / releases an on-screen button by id, like a finger would (tests, automation) */
  PressButton(id: string, down: boolean): void {
    const def = touchButtons.find((b) => b.id === id);
    if (def) this.PressFunctions(this.ButtonFunctions(def), down);
  }

  // ----- IHIDevice

  Process(): void {
    const x = this.stick.coords[0];
    const y = this.stick.coords[1];
    const active = this.stick.GetLength() >= touchStickDeadzone;
    for (let i = 0; i < buttonFunctionCount; i++) {
      this.previousFunctionButtonState[i] = this.functionButtonState[i];
      let state = this.held[i] > 0 || this.latched[i];
      if (i === F.e_ButtonFunction_Up) state = active && y > touchStickDeadzone * 0.5;
      else if (i === F.e_ButtonFunction_Down) state = active && y < -touchStickDeadzone * 0.5;
      else if (i === F.e_ButtonFunction_Right) state = active && x > touchStickDeadzone * 0.5;
      else if (i === F.e_ButtonFunction_Left) state = active && x < -touchStickDeadzone * 0.5;
      this.functionButtonState[i] = state;
      this.latched[i] = false;
    }
  }

  GetButton(buttonFunction: e_ButtonFunction): boolean {
    return this.functionButtonState[buttonFunction];
  }

  GetButtonValue(buttonFunction: e_ButtonFunction): number {
    switch (buttonFunction) {
      case F.e_ButtonFunction_Up:
        return Math.max(0, this.stick.coords[1]);
      case F.e_ButtonFunction_Down:
        return Math.max(0, -this.stick.coords[1]);
      case F.e_ButtonFunction_Right:
        return Math.max(0, this.stick.coords[0]);
      case F.e_ButtonFunction_Left:
        return Math.max(0, -this.stick.coords[0]);
      default:
        return this.functionButtonState[buttonFunction] ? 1.0 : 0.0;
    }
  }

  SetButton(buttonFunction: e_ButtonFunction, state: boolean): void {
    this.functionButtonState[buttonFunction] = state;
  }

  GetPreviousButtonState(buttonFunction: e_ButtonFunction): boolean {
    return this.previousFunctionButtonState[buttonFunction];
  }

  GetDirection(): Vector3 {
    if (this.stick.GetLength() < touchStickDeadzone) return new Vector3(0);
    return this.stick.GetNormalized(0);
  }

  GetDeviceType(): e_HIDeviceType {
    return this.deviceType;
  }

  GetIdentifier(): string {
    return this.identifier;
  }
}
