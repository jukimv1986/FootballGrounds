// First-match coaching ("tips"): the step list, the step logic, the control labels shown in the
// prompts and the stored progress. DOM-free so it can be unit tested: the match add-on
// (src/app/addons/tutorial.ts) samples the running match into a CoachSample every 10 ms game step
// and draws TutorialCoach.View() over the pitch; the menus (quick match, How to play) ask for the
// tips by passing WithTutorial(options) to StartMatchSession.

import type { MatchSessionOptions } from '../app/matchsession';
import type { SideSelection } from '../game/menu/menutask';
import { GetConfiguration } from '../game/globals';
import { GetKeyboard } from '../game/hid/controllers';
import { HIDGamepad, controllerButtonNames, defaultFunctionMapping } from '../game/hid/gamepad';
import { e_ButtonFunction, e_HIDeviceType, type IHIDevice } from '../game/hid/ihidevice';
import { HIDKeyboard, KeyCodeLabel, KeyboardConfigKey, defaultKeyIDs } from '../game/hid/keyboard';
import { touchButtonLayout } from '../game/hid/touch';
import { track } from './analytics';

const F = e_ButtonFunction;

// ----- steps

export type TutorialStepID = 'move' | 'sprint' | 'pass' | 'through' | 'cross' | 'shoot' | 'switch' | 'press' | 'tackle';
/** when a step can be done: 'attack' = your team has the ball, 'defend' = the opponents have it */
export type StepContext = 'any' | 'attack' | 'defend';
/** how the human's player played the ball */
export type BallTouch = 'short' | 'through' | 'high' | 'shot';

export interface TutorialStepDef {
  id: TutorialStepID;
  /** short name ("Nice! Sprint", the How to play list) */
  name: string;
  context: StepContext;
  /** the controls the prompt shows ('move' = the direction controls) */
  controls: e_ButtonFunction | 'move';
  title: string;
  /** one short line; {aim} = "the arrow keys" / "the stick" / "the joystick" */
  detail: string;
  /** steps done by holding an input: ms of play needed (cumulative) */
  hold_ms?: number;
}

/** in the order they are taught; attacking and defending steps are picked by the situation */
export const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  { id: 'move', name: 'Move', context: 'any', controls: 'move', title: 'Move', detail: 'Your player has the coloured name tag', hold_ms: 900 },
  { id: 'sprint', name: 'Sprint', context: 'any', controls: F.e_ButtonFunction_Sprint, title: 'Hold to sprint', detail: 'Keep moving while you hold it', hold_ms: 700 },
  { id: 'pass', name: 'Short pass', context: 'attack', controls: F.e_ButtonFunction_ShortPass, title: 'Short pass', detail: 'Aim with {aim}, then tap' },
  { id: 'through', name: 'Through pass', context: 'attack', controls: F.e_ButtonFunction_LongPass, title: 'Through pass', detail: 'Into the space ahead of a runner' },
  { id: 'cross', name: 'High pass', context: 'attack', controls: F.e_ButtonFunction_HighPass, title: 'High pass or cross', detail: 'Lifts the ball over the defence' },
  { id: 'shoot', name: 'Shot', context: 'attack', controls: F.e_ButtonFunction_Shot, title: 'Shoot', detail: 'Hold longer for more power' },
  { id: 'switch', name: 'Switch player', context: 'defend', controls: F.e_ButtonFunction_Switch, title: 'Switch player', detail: 'Take the teammate nearest the ball' },
  { id: 'press', name: 'Pressing', context: 'defend', controls: F.e_ButtonFunction_Pressure, title: 'Hold to press', detail: 'Your player chases the ball carrier', hold_ms: 600 },
  { id: 'tackle', name: 'Sliding tackle', context: 'defend', controls: F.e_ButtonFunction_Sliding, title: 'Sliding tackle', detail: 'Time it: a late slide is a foul' },
];

export const CONTEXT_LABELS: Record<StepContext, string> = { any: '', attack: 'With the ball', defend: 'Without the ball' };

export type SetPieceKind = 'kickoff' | 'goalkick' | 'freekick' | 'corner' | 'throwin' | 'penalty';

export const SET_PIECE_NAMES: Record<SetPieceKind, string> = {
  kickoff: 'kick-off',
  goalkick: 'goal kick',
  freekick: 'free kick',
  corner: 'corner',
  throwin: 'throw-in',
  penalty: 'penalty',
};

/** what the add-on reads from the match every game step */
export interface CoachSample {
  /** ms since the previous sample (a game step is 10 ms) */
  dt_ms: number;
  /** the match is running: ball in play or a set piece, not paused or replaying */
  live: boolean;
  /** open play (no set piece): the player can move */
  openPlay: boolean;
  /** who is on the ball: true = the human's team, false = the opponents, null = unclear */
  attacking: boolean | null;
  /** the human's player takes the set piece being played (the match waits for a pass) */
  setPiece: SetPieceKind | null;
  /** direction input */
  moving: boolean;
  /** sprint held */
  sprinting: boolean;
  /** pressure held (the short pass control without the ball) */
  pressing: boolean;
  /** the human's player played the ball this step */
  touch: BallTouch | null;
  /** the human switched player with the switch control this step */
  switched: boolean;
  /** the human's player started a sliding tackle this step */
  sliding: boolean;
}

export function EmptySample(dt_ms = 10): CoachSample {
  return { dt_ms, live: false, openPlay: false, attacking: null, setPiece: null, moving: false, sprinting: false, pressing: false, touch: null, switched: false, sliding: false };
}

export interface CoachView {
  /** hidden: nothing on screen (before the first prompt, after the end, skipped) */
  phase: 'hidden' | 'prompt' | 'praise' | 'finished';
  /** the step prompted (phase 'prompt') or just completed (phase 'praise') */
  step: TutorialStepDef | null;
  /** the prompt cannot be done in this situation yet (shown as "next, with/without the ball") */
  waiting: boolean;
  /** the human must take a set piece: prompt for a pass (also after the pass step was done) */
  setPiece: SetPieceKind | null;
  /** 0 .. 1 for hold steps */
  hold: number;
  completed: number;
  total: number;
  /** ids of the completed steps */
  done: ReadonlySet<TutorialStepID>;
}

export type CoachEvent = { type: 'step'; id: TutorialStepID; completed: number } | { type: 'done' };

export interface CoachTiming {
  /** play time before the first prompt */
  intro_ms: number;
  /** how long "Nice!" stays */
  praise_ms: number;
  /** how long the closing message stays */
  finish_ms: number;
  /** the situation (who has the ball) must last this long before the prompts follow it */
  context_ms: number;
  /** a prompt stays at least this long before the situation may replace it */
  minShow_ms: number;
  /** a set piece the human has not taken after this long brings up the pass prompt again */
  setPieceHint_ms: number;
}

export const DEFAULT_COACH_TIMING: CoachTiming = { intro_ms: 1200, praise_ms: 1300, finish_ms: 4500, context_ms: 600, minShow_ms: 3000, setPieceHint_ms: 2500 };

/**
 * The step logic: which prompt to show (adapting to who has the ball), detection of each step
 * from the samples, "Nice!" feedback and the end. Steps are credited whenever they happen, also
 * out of order (a player who already shoots never sees the shooting prompt).
 */
export class TutorialCoach {
  protected steps: readonly TutorialStepDef[];
  protected timing: CoachTiming;
  protected done = new Set<TutorialStepID>();
  protected held = new Map<TutorialStepID, number>();
  protected playTime_ms = 0;
  protected context: 'attack' | 'defend' | null = null;
  protected contextCandidate: 'attack' | 'defend' | null = null;
  protected contextCandidate_ms = 0;
  protected current: TutorialStepDef | null = null;
  protected currentShown_ms = 0;
  protected praise: TutorialStepDef | null = null;
  protected praiseLeft_ms = 0;
  protected finishLeft_ms = 0;
  protected finished = false;
  protected skipped = false;
  protected setPiece: SetPieceKind | null = null;
  protected setPieceWait_ms = 0;

  constructor(steps: readonly TutorialStepDef[] = TUTORIAL_STEPS, timing: Partial<CoachTiming> = {}) {
    this.steps = steps;
    this.timing = { ...DEFAULT_COACH_TIMING, ...timing };
  }

  Total(): number {
    return this.steps.length;
  }

  Completed(): number {
    return this.done.size;
  }

  IsFinished(): boolean {
    return this.finished;
  }

  IsSkipped(): boolean {
    return this.skipped;
  }

  /** the situation the prompts follow (smoothed) */
  Context(): 'attack' | 'defend' | null {
    return this.context;
  }

  /** stops coaching (the Skip button) */
  Skip(): void {
    if (this.finished) return;
    this.skipped = true;
    this.finished = true;
    this.finishLeft_ms = 0;
    this.praise = null;
  }

  /** feeds one game step; returns the steps completed (and 'done' after the last one) */
  Step(s: CoachSample): CoachEvent[] {
    const events: CoachEvent[] = [];
    const dt = Math.max(0, s.dt_ms);
    if (this.finished) {
      this.finishLeft_ms = Math.max(0, this.finishLeft_ms - dt);
      return events;
    }
    this.UpdateContext(s, dt);
    if (s.live) this.playTime_ms += dt;
    this.setPiece = s.live ? s.setPiece : null;
    this.setPieceWait_ms = this.setPiece ? this.setPieceWait_ms + dt : 0;

    // detection: every pending step counts, in or out of turn
    for (const step of this.steps) {
      if (this.done.has(step.id)) continue;
      if (this.Detect(step, s, dt)) {
        this.done.add(step.id);
        this.praise = step;
        this.praiseLeft_ms = this.timing.praise_ms;
        events.push({ type: 'step', id: step.id, completed: this.done.size });
      }
    }
    if (this.done.size >= this.steps.length) {
      this.finished = true;
      this.finishLeft_ms = this.timing.praise_ms + this.timing.finish_ms;
      events.push({ type: 'done' });
      return events;
    }

    if (this.praise && events.length === 0) {
      this.praiseLeft_ms -= dt;
      if (this.praiseLeft_ms <= 0) this.praise = null;
    }
    this.ChoosePrompt(dt);
    return events;
  }

  protected UpdateContext(s: CoachSample, dt: number): void {
    if (s.attacking === null) return;
    const candidate = s.attacking ? 'attack' : 'defend';
    if (this.context === null) {
      this.context = candidate;
      this.contextCandidate = candidate;
      return;
    }
    if (candidate === this.context) {
      this.contextCandidate = candidate;
      this.contextCandidate_ms = 0;
      return;
    }
    if (candidate !== this.contextCandidate) {
      this.contextCandidate = candidate;
      this.contextCandidate_ms = 0;
    }
    this.contextCandidate_ms += dt;
    if (this.contextCandidate_ms >= this.timing.context_ms) this.context = candidate;
  }

  protected Hold(step: TutorialStepDef, active: boolean, dt: number): boolean {
    if (!active) return false;
    const t = (this.held.get(step.id) ?? 0) + dt;
    this.held.set(step.id, t);
    return t >= (step.hold_ms ?? 0);
  }

  protected Detect(step: TutorialStepDef, s: CoachSample, dt: number): boolean {
    const open = s.live && s.openPlay;
    switch (step.id) {
      case 'move':
        return this.Hold(step, open && s.moving, dt);
      case 'sprint':
        return this.Hold(step, open && s.moving && s.sprinting, dt);
      case 'press':
        return this.Hold(step, open && s.pressing && this.context === 'defend' && s.attacking !== true, dt);
      case 'pass':
        return s.touch === 'short';
      case 'through':
        return s.touch === 'through';
      case 'cross':
        return s.touch === 'high';
      case 'shoot':
        return s.touch === 'shot';
      case 'switch':
        return s.switched;
      case 'tackle':
        return s.sliding;
    }
  }

  protected Fits(step: TutorialStepDef): boolean {
    return step.context === 'any' || this.context === null || step.context === this.context;
  }

  /** the prompt the situation asks for */
  protected Desired(): TutorialStepDef | null {
    const pending = this.steps.filter((step) => !this.done.has(step.id));
    if (pending.length === 0) return null;
    // the match waits for the human's set piece: the short pass is what to do
    if (this.setPiece) {
      const pass = pending.find((step) => step.id === 'pass');
      if (pass) return pass;
    }
    return pending.find((step) => this.Fits(step)) ?? pending[0];
  }

  protected ChoosePrompt(dt: number): void {
    if (this.playTime_ms < this.timing.intro_ms && !this.setPiece) return;
    const desired = this.Desired();
    const keep = this.current !== null && !this.done.has(this.current.id) && this.currentShown_ms < this.timing.minShow_ms && !(this.setPiece && desired?.id === 'pass');
    if (!keep && desired !== this.current) {
      this.current = desired;
      this.currentShown_ms = 0;
    }
    this.currentShown_ms += dt;
  }

  View(): CoachView {
    const base = { completed: this.done.size, total: this.steps.length, done: this.done as ReadonlySet<TutorialStepID>, setPiece: null, hold: 0, waiting: false };
    if (this.finished) {
      if (this.skipped || this.finishLeft_ms <= 0) return { ...base, phase: 'hidden', step: null };
      // "Nice!" for the last step first, then the closing message
      if (this.finishLeft_ms > this.timing.finish_ms && this.praise) return { ...base, phase: 'praise', step: this.praise };
      return { ...base, phase: 'finished', step: null };
    }
    if (this.praise) return { ...base, phase: 'praise', step: this.praise };
    // a set piece the human has not taken for a while: show how to play it (pass step done or not)
    if (this.setPiece && this.setPieceWait_ms >= this.timing.setPieceHint_ms && (this.current === null || this.current.id !== 'pass')) {
      const pass = this.steps.find((step) => step.id === 'pass') ?? null;
      return { ...base, phase: 'prompt', step: pass, setPiece: this.setPiece };
    }
    const step = this.current;
    if (!step) return { ...base, phase: 'hidden', step: null };
    const setPiece = step.id === 'pass' ? this.setPiece : null;
    const hold = step.hold_ms ? Math.min(1, (this.held.get(step.id) ?? 0) / step.hold_ms) : 0;
    return { ...base, phase: 'prompt', step, setPiece, hold, waiting: !setPiece && !this.Fits(step) };
  }
}

// ----- asking for the tips (menus -> add-on)

export type TutorialSource = 'first_match' | 'how_to_play';

/** MatchSessionOptions plus the tips request (passed through the session to the add-on) */
export type TutorialMatchOptions = MatchSessionOptions & { tutorial?: { source: TutorialSource } };

/** the session options with the in-match tips turned on */
export function WithTutorial<T extends MatchSessionOptions>(options: T, source: TutorialSource): T & TutorialMatchOptions {
  return Object.assign(options, { tutorial: { source } });
}

/** the tips request of a session, if any */
export function TutorialRequestOf(options: MatchSessionOptions): { source: TutorialSource } | null {
  const request = (options as TutorialMatchOptions).tutorial;
  return request && (request.source === 'first_match' || request.source === 'how_to_play') ? request : null;
}

/** the controller and team of the (first) human player in a controller setup, null when nobody plays */
export function FirstHuman(sides: readonly SideSelection[]): { controllerID: number; teamID: 0 | 1 } | null {
  const side = sides.find((s) => s.side !== 0);
  return side ? { controllerID: side.controllerID, teamID: side.side < 0 ? 0 : 1 } : null;
}

// ----- stored progress

export const TUTORIAL_STORAGE_KEY = 'football.tutorial';

export interface TutorialRecord {
  version: 1;
  /** the first-match tips: finished, skipped (also "No thanks" on the offer), or left part way */
  state?: 'done' | 'skipped' | 'partial';
  /** steps completed in the last tips match */
  steps?: number;
  /** the one-off "be a pro" tip of career matches was shown */
  proTip?: boolean;
}

/** what the record needs from localStorage (tests pass an in-memory one) */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): KeyValueStore | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function LoadTutorialRecord(storage: KeyValueStore | null = browserStorage()): TutorialRecord {
  const record: TutorialRecord = { version: 1 };
  try {
    const raw = storage?.getItem(TUTORIAL_STORAGE_KEY);
    if (!raw) return record;
    const parsed = JSON.parse(raw) as Partial<TutorialRecord>;
    if (parsed.state === 'done' || parsed.state === 'skipped' || parsed.state === 'partial') record.state = parsed.state;
    if (typeof parsed.steps === 'number' && Number.isFinite(parsed.steps)) record.steps = Math.max(0, Math.round(parsed.steps));
    if (parsed.proTip === true) record.proTip = true;
  } catch {
    // unreadable: start over
  }
  return record;
}

/** merges the change into the stored record (storage errors are ignored) */
export function SaveTutorialRecord(change: Partial<TutorialRecord>, storage: KeyValueStore | null = browserStorage()): TutorialRecord {
  const record = { ...LoadTutorialRecord(storage), ...change, version: 1 as const };
  try {
    storage?.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // private mode / storage full: the offer may come again, nothing else breaks
  }
  return record;
}

/** true until the player has finished, skipped or declined the first-match tips */
export function ShouldOfferTutorial(storage: KeyValueStore | null = browserStorage()): boolean {
  return LoadTutorialRecord(storage).state === undefined;
}

/** "No thanks" on the first-match offer */
export function DeclineTutorial(storage: KeyValueStore | null = browserStorage()): void {
  SaveTutorialRecord({ state: 'skipped', steps: 0 }, storage);
  track('tutorial_done', { skipped: true, steps: 0, via: 'offer', source: 'first_match' });
}

// ----- control labels

export type ControlKind = 'keyboard' | 'gamepad' | 'touch';

export interface ControlLabel {
  text: string;
  /** css classes of the key cap (gamepad face buttons are coloured like the menus' hints) */
  className: string;
}

export interface ControlLabels {
  kind: ControlKind;
  /** the key / button for a button function */
  Button(f: e_ButtonFunction): ControlLabel;
  /** the direction controls: four keys, or one stick / joystick label */
  Move(): ControlLabel[];
  /** words for the {aim} placeholder */
  aim: string;
}

/** the key code bound to a function (the live keyboard, else the configuration, else the default) */
export function KeyCodeFor(f: e_ButtonFunction): string {
  const keyboard = GetKeyboard();
  if (keyboard) return keyboard.GetFunctionMapping(f);
  try {
    const stored = GetConfiguration().Get(KeyboardConfigKey(f), '');
    if (stored !== '' && !/^-?\d+$/.test(stored)) return stored;
  } catch {
    // no configuration yet
  }
  return defaultKeyIDs[f];
}

export function KeyboardLabels(codeFor: (f: e_ButtonFunction) => string = KeyCodeFor): ControlLabels {
  const key = (f: e_ButtonFunction): ControlLabel => ({ text: KeyCodeLabel(codeFor(f)), className: 'kbd' });
  const arrows = [F.e_ButtonFunction_Up, F.e_ButtonFunction_Left, F.e_ButtonFunction_Down, F.e_ButtonFunction_Right].every((f) => codeFor(f) === defaultKeyIDs[f]);
  return {
    kind: 'keyboard',
    Button: key,
    Move: () => [F.e_ButtonFunction_Left, F.e_ButtonFunction_Up, F.e_ButtonFunction_Down, F.e_ButtonFunction_Right].map(key),
    aim: arrows ? 'the arrow keys' : 'the direction keys',
  };
}

const PAD_FACE = new Set(['A', 'B', 'X', 'Y']);

export function GamepadLabels(pad: { GetFunctionMapping(f: e_ButtonFunction): number } | null = null): ControlLabels {
  return {
    kind: 'gamepad',
    Button: (f) => {
      const text = controllerButtonNames[pad ? pad.GetFunctionMapping(f) : defaultFunctionMapping[f]] ?? '?';
      return { text, className: `pad${PAD_FACE.has(text) ? ` pad-${text.toLowerCase()}` : ''}` };
    },
    Move: () => [{ text: 'Left stick', className: 'pad pad-stick' }],
    aim: 'the stick',
  };
}

export function TouchLabels(): ControlLabels {
  return {
    kind: 'touch',
    Button: (f) => {
      const def = touchButtonLayout.find((b) => b.functions.includes(f));
      return { text: def ? def.label : '?', className: `touch touch-${def?.id ?? 'none'}` };
    },
    Move: () => [{ text: 'Joystick', className: 'touch touch-stick' }],
    aim: 'the joystick',
  };
}

/** what kind of controls a controller is */
export function ControlKindOf(device: IHIDevice | null | undefined): ControlKind {
  if (!device) return 'keyboard';
  if (device.GetIdentifier() === 'touch') return 'touch';
  if (device.GetDeviceType() === e_HIDeviceType.e_HIDeviceType_Gamepad) return 'gamepad';
  return 'keyboard';
}

/** the labels for a controller: its real (rebound) keys / buttons */
export function LabelsFor(device: IHIDevice | null | undefined): ControlLabels {
  const kind = ControlKindOf(device);
  if (kind === 'touch') return TouchLabels();
  if (kind === 'gamepad') return GamepadLabels(device instanceof HIDGamepad ? device : null);
  if (device instanceof HIDKeyboard) return KeyboardLabels((f) => device.GetFunctionMapping(f));
  return KeyboardLabels();
}

/** labels for a kind of controls without a device (the How to play screen) */
export function LabelsForKind(kind: ControlKind): ControlLabels {
  if (kind === 'touch') return TouchLabels();
  if (kind === 'gamepad') return GamepadLabels();
  return KeyboardLabels();
}

/** the step's controls as labels */
export function StepControls(step: TutorialStepDef, labels: ControlLabels): ControlLabel[] {
  return step.controls === 'move' ? labels.Move() : [labels.Button(step.controls)];
}

/** the step's detail line for these controls */
export function StepDetail(step: TutorialStepDef, labels: ControlLabels): string {
  return step.detail.replace('{aim}', labels.aim);
}

/** keys the tips' own Skip key may use (the first one the keyboard does not use) */
export const SKIP_KEY_CANDIDATES = ['KeyT', 'KeyH', 'KeyK', 'KeyP'];

export function SkipKeyCode(mapped: ReadonlySet<string>): string | null {
  return SKIP_KEY_CANDIDATES.find((code) => !mapped.has(code)) ?? null;
}
