// Match add-on: the first-match tips and the one-off "be a pro" tip of career matches.
//
// Tips run only when the session asks for them (WithTutorial(options) from src/ui/tutorial.ts:
// the first quick match, How to play). Every game step a MatchProbe reads the running match and
// the human's controller into a CoachSample: direction input, sprint / pressure held, the human's
// player touching the ball during a pass / shot animation, the switch control changing the
// selected player, a sliding tackle starting, who is on the ball and whether the human must take
// a set piece. TutorialCoach (src/ui/tutorial.ts) turns that into prompts, which a compact card
// above the radar shows with the player's real keys / pad buttons / touch buttons. The card never
// takes the focus or blocks the pitch; Skip (mouse / touch, a key the match does not use, or R3
// on a pad) turns the tips off.

import { e_FunctionType, e_SetPiece } from '../../game/gamedefines';
import { GetControllers } from '../../game/globals';
import { HIDGamepad, browserGamepadSource } from '../../game/hid/gamepad';
import { e_ButtonFunction, type IHIDevice } from '../../game/hid/ihidevice';
import { HIDKeyboard, KeyCodeLabel } from '../../game/hid/keyboard';
import type { Match } from '../../game/onthepitch/match';
import { track } from '../../ui/analytics';
import { h } from '../../ui/dom';
import { icon } from '../../ui/icons';
import {
  CONTEXT_LABELS,
  EmptySample,
  FirstHuman,
  LabelsFor,
  LoadTutorialRecord,
  SET_PIECE_NAMES,
  SaveTutorialRecord,
  SkipKeyCode,
  StepControls,
  StepDetail,
  TutorialCoach,
  TutorialRequestOf,
  type BallTouch,
  type CoachEvent,
  type CoachSample,
  type CoachView,
  type ControlLabel,
  type ControlLabels,
  type SetPieceKind,
  type TutorialSource,
} from '../../ui/tutorial';
import { RegisterMatchAddon, type MatchAddon, type MatchAddonContext } from '../matchaddonregistry';
import '../../ui/tutorial.css';

const F = e_ButtonFunction;

// ----- reading the match

/** the parts of the match API the probe reads (the port satisfies it; tests pass fakes) */
export interface ProbePlayer {
  GetID(): number;
  GetLastTouchTime_ms(): number;
  GetCurrentFunctionType(): e_FunctionType;
}

export interface ProbeTeam {
  IsHumanControlled(playerID: number): boolean;
  GetController(): { GetPieceTaker(): ProbePlayer | null; GetSetPieceType(): e_SetPiece };
}

export interface ProbeMatch {
  GetTeam(teamID: number): ProbeTeam;
  GetActiveTeamPlayers(teamID: number, players: ProbePlayer[]): unknown;
  GetActualTime_ms(): number;
  IsInPlay(): boolean;
  IsInSetPiece(): boolean;
  GetPause(): boolean;
  GetBestPossessionTeamID(): number;
}

/** what the probe reads from the human's controller */
export type ProbeDevice = Pick<IHIDevice, 'GetButton' | 'GetPreviousButtonState' | 'GetDirection'>;

/** a touch by a player the human controlled this recently counts as the human's */
const recentControl_ms = 400;
/** the selected player must change this soon after the switch control */
const switchWindow_ms = 300;

export function BallTouchOf(f: e_FunctionType): BallTouch | null {
  switch (f) {
    case e_FunctionType.e_FunctionType_ShortPass:
      return 'short';
    case e_FunctionType.e_FunctionType_LongPass:
      return 'through';
    case e_FunctionType.e_FunctionType_HighPass:
      return 'high';
    case e_FunctionType.e_FunctionType_Shot:
      return 'shot';
    default:
      return null;
  }
}

export function SetPieceKindOf(type: e_SetPiece): SetPieceKind | null {
  switch (type) {
    case e_SetPiece.e_SetPiece_KickOff:
      return 'kickoff';
    case e_SetPiece.e_SetPiece_GoalKick:
      return 'goalkick';
    case e_SetPiece.e_SetPiece_FreeKick:
      return 'freekick';
    case e_SetPiece.e_SetPiece_Corner:
      return 'corner';
    case e_SetPiece.e_SetPiece_ThrowIn:
      return 'throwin';
    case e_SetPiece.e_SetPiece_Penalty:
      return 'penalty';
    default:
      return null;
  }
}

/** samples the match and the human's controller once per game step */
export class MatchProbe {
  protected scratch: ProbePlayer[] = [];
  protected lastTouch = new Map<number, number>();
  protected lastFunction = new Map<number, e_FunctionType>();
  protected lastControlled = new Map<number, number>();
  protected lastSelection = '';
  protected switchPressedAt = -Infinity;

  constructor(
    protected match: ProbeMatch,
    protected teamID: 0 | 1,
    protected device: ProbeDevice,
  ) {}

  Sample(dt_ms: number, paused = false): CoachSample {
    const s = EmptySample(dt_ms);
    const m = this.match;
    const now = m.GetActualTime_ms();
    const setPiece = m.IsInSetPiece();
    s.live = m.IsInPlay() && !m.GetPause() && !paused;
    s.openPlay = s.live && !setPiece;
    const best = m.GetBestPossessionTeamID();
    s.attacking = best === this.teamID ? true : best === 1 - this.teamID ? false : null;

    const team = m.GetTeam(this.teamID);
    this.scratch.length = 0;
    m.GetActiveTeamPlayers(this.teamID, this.scratch);
    let selection = '';
    for (const p of this.scratch) {
      const id = p.GetID();
      if (team.IsHumanControlled(id)) {
        this.lastControlled.set(id, now);
        selection += `${id},`;
      }
      const humans = now - (this.lastControlled.get(id) ?? -Infinity) <= recentControl_ms;
      const f = p.GetCurrentFunctionType();
      // the human's player played the ball: the animation it is in says how
      const touch_ms = p.GetLastTouchTime_ms();
      const previousTouch = this.lastTouch.get(id);
      this.lastTouch.set(id, touch_ms);
      if (humans && previousTouch !== undefined && touch_ms > previousTouch) s.touch = BallTouchOf(f) ?? s.touch;
      // ... or went into a sliding tackle
      const previousFunction = this.lastFunction.get(id);
      this.lastFunction.set(id, f);
      if (humans && f === e_FunctionType.e_FunctionType_Sliding && previousFunction !== undefined && previousFunction !== f) s.sliding = true;
    }

    const d = this.device;
    if (d.GetButton(F.e_ButtonFunction_Switch) && !d.GetPreviousButtonState(F.e_ButtonFunction_Switch)) this.switchPressedAt = now;
    if (selection !== this.lastSelection && this.lastSelection !== '' && selection !== '' && now - this.switchPressedAt <= switchWindow_ms) {
      s.switched = true;
      this.switchPressedAt = -Infinity;
    }
    this.lastSelection = selection;

    const controlling = selection !== '';
    s.moving = controlling && d.GetDirection().GetLength() > 0.3;
    s.sprinting = controlling && d.GetButton(F.e_ButtonFunction_Sprint);
    s.pressing = controlling && d.GetButton(F.e_ButtonFunction_Pressure);

    if (s.live && setPiece) {
      const controller = team.GetController();
      const taker = controller.GetPieceTaker();
      if (taker && team.IsHumanControlled(taker.GetID())) s.setPiece = SetPieceKindOf(controller.GetSetPieceType());
    }
    return s;
  }
}

// ----- on screen

function keyCaps(labels: ControlLabel[]): HTMLElement {
  return h(
    'span',
    { class: `tut-keys ${labels.length > 1 ? 'tut-keys--multi' : ''}` },
    labels.map((l) => h('kbd', { class: `tut-key ${l.className}` }, l.text)),
  );
}

/** a check mark (the menu icon set has none) */
function CheckIcon(): SVGSVGElement {
  const svg = icon('info');
  svg.innerHTML = '<path d="M5 12.5l4.5 4.5L19 7.5"/>';
  return svg;
}

/** a short two-note chime through the match audio (respects the game volume) */
function Chime(audio: MatchAddonContext['audio']): void {
  if (!audio || audio.context.state !== 'running') return;
  try {
    const { context, output } = audio;
    const t = context.currentTime;
    [880, 1318.5].forEach((freq, i) => {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t + i * 0.085;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.1, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
      osc.connect(gain).connect(output);
      osc.start(start);
      osc.stop(start + 0.35);
    });
  } catch {
    // no sound, no problem
  }
}

/**
 * Keeps a card clear of the on-screen touch buttons: when they overlap (layouts differ between
 * phones and orientations), the card moves up above them. Cheap enough to call every few frames.
 */
function KeepClearOfTouchButtons(card: HTMLElement): void {
  if (card.hidden || typeof window === 'undefined') return;
  card.style.bottom = '';
  const buttons = document.querySelector<HTMLElement>('.touch-controls:not([hidden]) .touch-buttons');
  if (!buttons) return;
  const b = buttons.getBoundingClientRect();
  const c = card.getBoundingClientRect();
  if (b.width === 0 || c.width === 0) return;
  if (c.right > b.left && c.left < b.right && c.bottom > b.top - 8) card.style.bottom = `${Math.round(window.innerHeight - b.top + 10)}px`;
}

/** frames between two KeepClearOfTouchButtons() checks */
const layoutCheckFrames = 30;

interface CardOptions {
  labels: ControlLabels;
  /** key cap on the Skip button (keyboard key / pad button), none on touch */
  skipKey: string | null;
  onSkip: () => void;
}

/** the coaching card over the pitch */
class CoachCard {
  readonly root: HTMLElement;
  protected key = '';
  protected holdBar: HTMLElement | null = null;
  protected frames = 0;

  constructor(
    parent: HTMLElement,
    protected options: CardOptions,
  ) {
    this.root = h('div', { class: `tut tut--${options.labels.kind}`, hidden: true });
    parent.appendChild(this.root);
  }

  protected SkipButton(): HTMLElement {
    const skip = h(
      'button',
      { type: 'button', class: 'tut-skip', tabindex: '-1', 'aria-label': 'Skip tips', title: 'Turn the tips off' },
      h('span', {}, 'Skip'),
      this.options.skipKey ? h('kbd', { class: 'tut-skip-key' }, this.options.skipKey) : null,
    );
    // never takes the focus: Space / Enter / the pass keys keep driving the match
    skip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    skip.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.options.onSkip();
    });
    return skip;
  }

  protected Progress(view: CoachView, current: number): HTMLElement {
    const dots: HTMLElement[] = [];
    for (let i = 0; i < view.total; i++) dots.push(h('i', { class: i < view.completed ? 'is-done' : i === view.completed && current > view.completed ? 'is-now' : '' }));
    return h('span', { class: 'tut-count', 'aria-label': `Tip ${current} of ${view.total}` }, h('span', { class: 'tut-count-num' }, h('b', {}, String(current)), `/${view.total}`), h('span', { class: 'tut-dots', 'aria-hidden': 'true' }, dots));
  }

  Render(view: CoachView): void {
    const key = `${view.phase}|${view.step?.id ?? ''}|${view.waiting}|${view.setPiece ?? ''}|${view.completed}`;
    if (key !== this.key) {
      this.key = key;
      this.Build(view);
      this.frames = 0;
    }
    if (this.frames++ % layoutCheckFrames === 0) KeepClearOfTouchButtons(this.root);
    if (this.holdBar) this.holdBar.style.transform = `scaleX(${view.hold})`;
  }

  protected Build(view: CoachView): void {
    this.holdBar = null;
    if (view.phase === 'hidden') {
      this.root.hidden = true;
      this.root.replaceChildren();
      return;
    }
    const labels = this.options.labels;
    let card: HTMLElement;
    if (view.phase === 'prompt' && view.step) {
      const step = view.step;
      const kicker = view.setPiece
        ? `Your ${SET_PIECE_NAMES[view.setPiece]}`
        : view.waiting
          ? `Next · ${CONTEXT_LABELS[step.context].toLowerCase()}`
          : step.context !== 'any'
            ? CONTEXT_LABELS[step.context]
            : '';
      const detail = view.setPiece ? `The match waits for you: ${step.id === 'pass' ? 'tap to pass' : 'pass'}` : StepDetail(step, labels);
      this.holdBar = step.hold_ms ? h('i') : null;
      card = h(
        'div',
        { class: `tut-card is-prompt ${view.waiting ? 'is-waiting' : ''}` },
        this.Progress(view, Math.min(view.total, view.completed + 1)),
        keyCaps(StepControls(step, labels)),
        h(
          'div',
          { class: 'tut-text' },
          // the step count moves into this line on small screens (the count block is hidden there)
          h('div', { class: `tut-kicker ${kicker ? '' : 'tut-kicker--empty'}` }, h('span', { class: 'tut-kicker-count' }, `${Math.min(view.total, view.completed + 1)}/${view.total}`), kicker),
          h('div', { class: 'tut-title' }, step.title),
          h('div', { class: 'tut-detail' }, detail),
        ),
        this.SkipButton(),
        this.holdBar ? h('span', { class: 'tut-hold', 'aria-hidden': 'true' }, this.holdBar) : null,
      );
    } else if (view.phase === 'praise' && view.step) {
      card = h(
        'div',
        { class: 'tut-card is-praise' },
        this.Progress(view, view.completed),
        h('span', { class: 'tut-badge', 'aria-hidden': 'true' }, CheckIcon()),
        h('div', { class: 'tut-text' }, h('div', { class: 'tut-title' }, 'Nice!'), h('div', { class: 'tut-detail' }, `${view.step.name} ✓ · ${view.completed} of ${view.total} done`)),
        this.SkipButton(),
      );
    } else {
      card = h(
        'div',
        { class: 'tut-card is-finished' },
        h('span', { class: 'tut-badge', 'aria-hidden': 'true' }, icon('trophy')),
        h('div', { class: 'tut-text' }, h('div', { class: 'tut-title' }, "You're ready!"), h('div', { class: 'tut-detail' }, `All ${view.total} controls done · enjoy the match`)),
      );
    }
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    this.root.replaceChildren(card);
    this.root.hidden = false;
  }

  SetSuspended(suspended: boolean): void {
    this.root.classList.toggle('is-suspended', suspended);
  }

  Dispose(): void {
    this.root.remove();
  }
}

// ----- the tips add-on

class TutorialAddon implements MatchAddon {
  protected coach = new TutorialCoach();
  protected probe: MatchProbe;
  protected card: CoachCard;
  protected paused = false;
  protected keyHandler: ((e: KeyboardEvent) => void) | null = null;
  protected skipCode: string | null = null;
  protected padSkipDown = true;

  constructor(
    protected ctx: MatchAddonContext,
    protected source: TutorialSource,
    protected device: IHIDevice,
    teamID: 0 | 1,
    overlayRoot: HTMLElement,
  ) {
    this.probe = ProbeOf(ctx.match, teamID, device);
    const labels = LabelsFor(device);
    let skipKey: string | null = null;
    if (labels.kind === 'keyboard') {
      const keyboard = device instanceof HIDKeyboard ? device : GetControllers().find((c): c is HIDKeyboard => c instanceof HIDKeyboard);
      this.skipCode = SkipKeyCode(keyboard ? keyboard.GetMappedKeys() : new Set());
      skipKey = this.skipCode ? KeyCodeLabel(this.skipCode) : null;
    } else if (labels.kind === 'gamepad') {
      skipKey = 'R3';
    }
    this.card = new CoachCard(overlayRoot, { labels, skipKey, onSkip: () => this.Skip() });
    if (this.skipCode && typeof window !== 'undefined') {
      this.keyHandler = (e) => {
        if (e.code !== this.skipCode || e.repeat || this.paused || this.coach.IsFinished()) return;
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
        this.Skip();
      };
      window.addEventListener('keydown', this.keyHandler);
    }
  }

  OnStep(): void {
    // after the end only the closing message's timer runs
    const sample = this.coach.IsFinished() ? EmptySample(10) : this.probe.Sample(10, this.paused);
    const events = this.coach.Step(sample);
    if (events.length > 0) this.OnCoachEvents(events);
  }

  protected OnCoachEvents(events: CoachEvent[]): void {
    for (const event of events) {
      if (event.type === 'step') {
        track('tutorial_step', { step: event.id, completed: event.completed, source: this.source });
      } else {
        SaveTutorialRecord({ state: 'done', steps: this.coach.Completed() });
        track('tutorial_done', { skipped: false, steps: this.coach.Completed(), via: 'complete', source: this.source });
      }
    }
    Chime(this.ctx.audio);
  }

  OnFrame(): void {
    this.card.SetSuspended(this.paused || this.ctx.match.GetPause());
    this.card.Render(this.coach.View());
    this.PollPadSkip();
  }

  /** R3 (right stick press, unused by the match) on the human's pad skips */
  protected PollPadSkip(): void {
    if (!(this.device instanceof HIDGamepad) || this.coach.IsFinished()) return;
    const pad = browserGamepadSource(this.device.GetGamepadID());
    const down = !!pad?.buttons[11]?.pressed;
    if (down && !this.padSkipDown && !this.paused) this.Skip();
    this.padSkipDown = down;
  }

  OnPause(paused: boolean): void {
    this.paused = paused;
    this.card.SetSuspended(paused);
  }

  protected Skip(): void {
    if (this.coach.IsFinished()) return;
    const steps = this.coach.Completed();
    this.coach.Skip();
    this.card.Render(this.coach.View());
    if (LoadTutorialRecord().state !== 'done') SaveTutorialRecord({ state: 'skipped', steps });
    track('tutorial_done', { skipped: true, steps, via: 'skip', source: this.source });
    this.ctx.Toast('Tips off · find them again in How to play', { kind: 'info', duration_ms: 3500 });
  }

  Dispose(): void {
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler);
    this.keyHandler = null;
    this.card.Dispose();
    if (!this.coach.IsFinished()) {
      const steps = this.coach.Completed();
      // left part way: no more automatic offers once something was learned (How to play stays)
      if (steps > 0 && LoadTutorialRecord().state === undefined) SaveTutorialRecord({ state: 'partial', steps });
      track('tutorial_done', { skipped: true, steps, via: 'match_end', source: this.source });
    }
  }
}

// ----- "be a pro" (career): you control one player

const proTipDelay_ms = 1500;
const proTipTime_ms = 11000;

class ProTipAddon implements MatchAddon {
  protected root: HTMLElement;
  protected live_ms = 0;
  protected shownFor_ms = -1;
  protected paused = false;
  protected frames = 0;

  constructor(
    protected ctx: MatchAddonContext,
    overlayRoot: HTMLElement,
    device: IHIDevice | null,
    playerDatabaseID: number,
  ) {
    const labels = LabelsFor(device);
    const name = ctx.PlayerName(playerDatabaseID);
    const control = (f: e_ButtonFunction, text: string) => h('span', { class: 'tut-pro-control' }, keyCaps([labels.Button(f)]), text);
    const close = h('button', { type: 'button', class: 'tut-skip', tabindex: '-1', 'aria-label': 'Close tip' }, h('span', {}, 'Got it'));
    close.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    close.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.Hide();
    });
    this.root = h(
      'div',
      { class: `tut tut--pro tut--${labels.kind}`, hidden: true },
      h(
        'div',
        { class: 'tut-card is-pro', role: 'status', 'aria-live': 'polite' },
        h('span', { class: 'tut-badge', 'aria-hidden': 'true' }, icon('career')),
        h(
          'div',
          { class: 'tut-text' },
          h('div', { class: 'tut-kicker' }, 'Be a pro'),
          h('div', { class: 'tut-title' }, name && !name.startsWith('#') ? `You are ${name}` : 'You control one player'),
          h('div', { class: 'tut-detail' }, 'The camera follows you. Teammates play on their own.'),
          h(
            'div',
            { class: 'tut-pro-controls' },
            control(F.e_ButtonFunction_ShortPass, 'pass'),
            control(F.e_ButtonFunction_Shot, 'shoot'),
            control(F.e_ButtonFunction_Sprint, 'sprint'),
            control(F.e_ButtonFunction_Sliding, 'tackle'),
          ),
        ),
        close,
      ),
    );
    overlayRoot.appendChild(this.root);
  }

  OnStep(): void {
    const match = this.ctx.match;
    if (this.shownFor_ms < 0) {
      if (!this.paused && match.IsInPlay() && !match.GetPause()) this.live_ms += 10;
      if (this.live_ms >= proTipDelay_ms) {
        this.shownFor_ms = 0;
        this.root.hidden = false;
        KeepClearOfTouchButtons(this.root);
        SaveTutorialRecord({ proTip: true });
        track('tutorial_step', { step: 'pro_tip', completed: 0, source: 'career' });
      }
    } else if (!this.root.hidden) {
      this.shownFor_ms += 10;
      if (this.shownFor_ms >= proTipTime_ms) this.Hide();
    }
  }

  OnFrame(): void {
    this.root.classList.toggle('is-suspended', this.paused || this.ctx.match.GetPause());
    if (this.frames++ % layoutCheckFrames === 0) KeepClearOfTouchButtons(this.root);
  }

  OnPause(paused: boolean): void {
    this.paused = paused;
  }

  protected Hide(): void {
    this.root.classList.add('is-leaving');
    setTimeout(() => (this.root.hidden = true), 250);
  }

  Dispose(): void {
    this.root.remove();
  }
}

// ----- registration

RegisterMatchAddon('tutorial', (ctx) => {
  if (!ctx.overlayRoot || typeof document === 'undefined') return null;
  const human = FirstHuman(ctx.options.sides);
  const device = human ? (GetControllers()[human.controllerID] ?? null) : null;
  const request = TutorialRequestOf(ctx.options);
  if (request) {
    if (!human || !device) return null;
    return new TutorialAddon(ctx, request.source, device, human.teamID, ctx.overlayRoot);
  }
  const locked = ctx.options.lockedPlayerDatabaseID;
  if (locked !== undefined && !LoadTutorialRecord().proTip) return new ProTipAddon(ctx, ctx.overlayRoot, device, locked);
  return null;
});

// compile-time check: the port satisfies the probe's view of the match
export function ProbeOf(match: Match, teamID: 0 | 1, device: ProbeDevice): MatchProbe {
  const view: ProbeMatch = match;
  return new MatchProbe(view, teamID, device);
}
