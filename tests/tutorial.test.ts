// First-match tips (src/ui/tutorial.ts, src/app/addons/tutorial.ts): the step logic with fake
// samples, the match probe against a fake match, the stored progress, the control labels and the
// session request. No DOM.

import { afterEach, describe, expect, it } from 'vitest';
import { Vector3 } from '../src/engine/base/math/vector3';
import { e_FunctionType, e_SetPiece } from '../src/game/gamedefines';
import { e_ButtonFunction, e_HIDeviceType, type IHIDevice } from '../src/game/hid/ihidevice';
import { touchButtonLayout } from '../src/game/hid/touch';
import type { MatchSessionOptions } from '../src/app/matchsession';
import { BallTouchOf, MatchProbe, SetPieceKindOf, type ProbeMatch, type ProbePlayer } from '../src/app/addons/tutorial';
import { setAnalyticsProvider, type AnalyticsProps } from '../src/ui/analytics';
import {
  ControlKindOf,
  DeclineTutorial,
  EmptySample,
  FirstHuman,
  GamepadLabels,
  KeyboardLabels,
  LabelsFor,
  LoadTutorialRecord,
  SaveTutorialRecord,
  ShouldOfferTutorial,
  SkipKeyCode,
  StepControls,
  StepDetail,
  TUTORIAL_STEPS,
  TUTORIAL_STORAGE_KEY,
  TouchLabels,
  TutorialCoach,
  TutorialRequestOf,
  WithTutorial,
  type CoachSample,
  type KeyValueStore,
  type TutorialStepID,
} from '../src/ui/tutorial';

const F = e_ButtonFunction;

/** open play sample: ball in play, no set piece */
function play(over: Partial<CoachSample> = {}): CoachSample {
  return { ...EmptySample(10), live: true, openPlay: true, attacking: true, ...over };
}

/** runs ms of identical samples; returns the completed step ids */
function run(coach: TutorialCoach, ms: number, over: Partial<CoachSample> = {}): TutorialStepID[] {
  const done: TutorialStepID[] = [];
  for (let t = 0; t < ms; t += 10) for (const e of coach.Step(play(over))) if (e.type === 'step') done.push(e.id);
  return done;
}

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => void (data[k] = v) };
}

describe('tutorial coach', () => {
  it('waits a moment before the first prompt, then teaches moving', () => {
    const coach = new TutorialCoach();
    expect(coach.View().phase).toBe('hidden');
    run(coach, 500);
    expect(coach.View().phase).toBe('hidden');
    run(coach, 1000);
    const view = coach.View();
    expect(view.phase).toBe('prompt');
    expect(view.step?.id).toBe('move');
    expect(view.completed).toBe(0);
    expect(view.total).toBe(TUTORIAL_STEPS.length);
  });

  it('completes hold steps after enough play with the input held, with "Nice!" feedback', () => {
    const coach = new TutorialCoach();
    run(coach, 1500);
    // not live / not open play: no progress
    for (let t = 0; t < 2000; t += 10) coach.Step({ ...play({ moving: true }), live: false });
    for (let t = 0; t < 2000; t += 10) coach.Step({ ...play({ moving: true }), openPlay: false });
    expect(coach.Completed()).toBe(0);
    run(coach, 400, { moving: true });
    expect(coach.View().hold).toBeCloseTo(0.44, 1);
    // cumulative: letting go keeps the progress
    run(coach, 200);
    expect(run(coach, 600, { moving: true })).toEqual(['move']);
    const praise = coach.View();
    expect(praise.phase).toBe('praise');
    expect(praise.step?.id).toBe('move');
    expect(praise.completed).toBe(1);
    run(coach, 1400);
    expect(coach.View().phase).toBe('prompt');
    expect(coach.View().step?.id).toBe('sprint');
    // sprint counts only while moving
    run(coach, 1000, { sprinting: true });
    expect(coach.Completed()).toBe(1);
    expect(run(coach, 800, { sprinting: true, moving: true })).toEqual(['sprint']);
  });

  it('prompts attacking steps with the ball and defending steps without it', () => {
    const coach = new TutorialCoach();
    run(coach, 2000, { moving: true, sprinting: true });
    run(coach, 1500, { attacking: true });
    expect(coach.View().step?.id).toBe('pass');
    // the ball is lost: after the situation settles and the prompt was shown long enough
    run(coach, 4000, { attacking: false });
    expect(coach.Context()).toBe('defend');
    expect(coach.View().step?.id).toBe('switch');
    expect(coach.View().waiting).toBe(false);
    run(coach, 4000, { attacking: true });
    expect(coach.View().step?.id).toBe('pass');
  });

  it('does not flicker between prompts when possession changes quickly', () => {
    const coach = new TutorialCoach();
    run(coach, 2000, { moving: true, sprinting: true });
    run(coach, 1500, { attacking: true });
    expect(coach.View().step?.id).toBe('pass');
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      run(coach, 200, { attacking: i % 2 === 0 ? false : true });
      seen.add(coach.View().step?.id ?? '');
    }
    expect([...seen]).toEqual(['pass']);
    // unclear possession keeps the situation
    run(coach, 2000, { attacking: null });
    expect(coach.Context()).toBe('attack');
  });

  it('credits steps done out of turn and shows the waiting state for the other side of the ball', () => {
    const coach = new TutorialCoach();
    run(coach, 1500);
    expect(coach.View().step?.id).toBe('move');
    expect(run(coach, 10, { touch: 'shot' })).toEqual(['shoot']);
    expect(coach.View().phase).toBe('praise');
    expect(coach.View().step?.id).toBe('shoot');
    // finish everything but the defending steps while attacking
    run(coach, 2000, { moving: true, sprinting: true });
    for (const touch of ['short', 'through', 'high'] as const) run(coach, 10, { touch });
    run(coach, 5000, { attacking: true });
    const view = coach.View();
    expect(view.completed).toBe(6);
    expect(view.step?.context).toBe('defend');
    expect(view.waiting).toBe(true);
    // defending steps
    run(coach, 5000, { attacking: false });
    expect(coach.View().waiting).toBe(false);
    expect(run(coach, 10, { switched: true })).toEqual(['switch']);
    expect(run(coach, 700, { attacking: false, pressing: true })).toEqual(['press']);
  });

  it('counts pressing only when the opponents have the ball', () => {
    const coach = new TutorialCoach();
    run(coach, 3000, { attacking: true, pressing: true });
    expect(coach.Completed()).toBe(0);
    expect(run(coach, 2000, { attacking: false, pressing: true })).toContain('press');
  });

  it('asks for a pass when the human takes a set piece', () => {
    const coach = new TutorialCoach();
    // kick-off: prompt right away, before the intro delay
    coach.Step(play({ openPlay: false, setPiece: 'kickoff' }));
    let view = coach.View();
    expect(view.phase).toBe('prompt');
    expect(view.step?.id).toBe('pass');
    expect(view.setPiece).toBe('kickoff');
    expect(run(coach, 10, { openPlay: false, setPiece: 'kickoff', touch: 'short' })).toEqual(['pass']);
    run(coach, 4000, { moving: true });
    // a throw-in later: after a while the pass prompt comes back as a hint
    run(coach, 1000, { openPlay: false, setPiece: 'throwin' });
    expect(coach.View().setPiece).toBe(null);
    run(coach, 2000, { openPlay: false, setPiece: 'throwin' });
    view = coach.View();
    expect(view.phase).toBe('prompt');
    expect(view.step?.id).toBe('pass');
    expect(view.setPiece).toBe('throwin');
    run(coach, 100);
    expect(coach.View().setPiece).toBe(null);
  });

  it('ends with the closing message once every step is done', () => {
    const coach = new TutorialCoach();
    run(coach, 2000, { moving: true, sprinting: true });
    for (const touch of ['short', 'through', 'high', 'shot'] as const) run(coach, 10, { touch });
    run(coach, 10, { switched: true });
    run(coach, 10, { sliding: true });
    const events = [];
    for (let t = 0; t < 2000 && !coach.IsFinished(); t += 10) events.push(...coach.Step(play({ attacking: false, pressing: true })));
    expect(events.map((e) => e.type)).toEqual(['step', 'done']);
    expect(coach.IsFinished()).toBe(true);
    expect(coach.IsSkipped()).toBe(false);
    expect(coach.View().phase).toBe('praise');
    run(coach, 1400);
    expect(coach.View().phase).toBe('finished');
    run(coach, 5000);
    expect(coach.View().phase).toBe('hidden');
    // nothing more happens
    expect(coach.Step(play({ touch: 'shot' }))).toEqual([]);
  });

  it('can be skipped', () => {
    const coach = new TutorialCoach();
    run(coach, 1500, { moving: true });
    coach.Skip();
    expect(coach.IsFinished()).toBe(true);
    expect(coach.IsSkipped()).toBe(true);
    expect(coach.View().phase).toBe('hidden');
    expect(coach.Step(play({ touch: 'shot' }))).toEqual([]);
  });
});

// ----- match probe

class FakePlayer implements ProbePlayer {
  touch_ms = 0;
  f = e_FunctionType.e_FunctionType_Movement;
  constructor(readonly id: number) {}
  GetID(): number {
    return this.id;
  }
  GetLastTouchTime_ms(): number {
    return this.touch_ms;
  }
  GetCurrentFunctionType(): e_FunctionType {
    return this.f;
  }
}

function fakeMatch() {
  const players = [new FakePlayer(1), new FakePlayer(2), new FakePlayer(3)];
  const opponents = [new FakePlayer(11)];
  const state = {
    time: 1000,
    inPlay: true,
    setPiece: false,
    paused: false,
    best: 0,
    selected: 1,
    taker: null as FakePlayer | null,
    setPieceType: e_SetPiece.e_SetPiece_None,
  };
  const team = {
    IsHumanControlled: (id: number) => id === state.selected,
    GetController: () => ({ GetPieceTaker: () => state.taker, GetSetPieceType: () => state.setPieceType }),
  };
  const match: ProbeMatch = {
    GetTeam: () => team,
    GetActiveTeamPlayers: (teamID, out) => out.push(...(teamID === 0 ? players : opponents)),
    GetActualTime_ms: () => state.time,
    IsInPlay: () => state.inPlay,
    IsInSetPiece: () => state.setPiece,
    GetPause: () => state.paused,
    GetBestPossessionTeamID: () => state.best,
  };
  return { match, players, state };
}

function fakeDevice() {
  const held = new Set<e_ButtonFunction>();
  const previous = new Set<e_ButtonFunction>();
  const dir = { x: 0, y: 0 };
  return {
    held,
    previous,
    dir,
    GetButton: (f: e_ButtonFunction) => held.has(f),
    GetPreviousButtonState: (f: e_ButtonFunction) => previous.has(f),
    GetDirection: () => new Vector3(dir.x, dir.y, 0),
  };
}

describe('match probe', () => {
  it('reads input, possession and the human player touching the ball', () => {
    const { match, players, state } = fakeMatch();
    const device = fakeDevice();
    const probe = new MatchProbe(match, 0, device);
    let s = probe.Sample(10);
    expect(s).toMatchObject({ live: true, openPlay: true, attacking: true, moving: false, touch: null });
    state.best = 1;
    expect(probe.Sample(10).attacking).toBe(false);
    state.best = -1;
    expect(probe.Sample(10).attacking).toBe(null);

    device.dir.x = 1;
    device.held.add(F.e_ButtonFunction_Sprint).add(F.e_ButtonFunction_Pressure);
    s = probe.Sample(10);
    expect(s).toMatchObject({ moving: true, sprinting: true, pressing: true });

    // the selected player passes: a touch during a short pass animation
    state.time += 10;
    players[0].f = e_FunctionType.e_FunctionType_ShortPass;
    players[0].touch_ms = state.time;
    expect(probe.Sample(10).touch).toBe('short');
    expect(probe.Sample(10).touch).toBe(null);
    // a CPU-controlled teammate's touch does not count
    state.time += 10;
    players[2].f = e_FunctionType.e_FunctionType_Shot;
    players[2].touch_ms = state.time;
    expect(probe.Sample(10).touch).toBe(null);
    // ... but the human's shot does, even if the game switched player right after it
    state.time += 10;
    players[0].f = e_FunctionType.e_FunctionType_Shot;
    players[0].touch_ms = state.time;
    state.selected = 2;
    expect(probe.Sample(10).touch).toBe('shot');
  });

  it('detects a sliding tackle and a switch made with the switch control', () => {
    const { match, players, state } = fakeMatch();
    const device = fakeDevice();
    const probe = new MatchProbe(match, 0, device);
    probe.Sample(10);
    players[0].f = e_FunctionType.e_FunctionType_Sliding;
    expect(probe.Sample(10).sliding).toBe(true);
    expect(probe.Sample(10).sliding).toBe(false);

    // the game switching player on its own is not a switch
    state.time += 10;
    state.selected = 2;
    expect(probe.Sample(10).switched).toBe(false);
    // pressing switch and the selection changing is
    state.time += 10;
    device.held.add(F.e_ButtonFunction_Switch);
    state.selected = 3;
    expect(probe.Sample(10).switched).toBe(true);
    device.previous.add(F.e_ButtonFunction_Switch);
    state.time += 10;
    expect(probe.Sample(10).switched).toBe(false);
  });

  it('knows when the human must take a set piece and when play is stopped', () => {
    const { match, players, state } = fakeMatch();
    const probe = new MatchProbe(match, 0, fakeDevice());
    state.setPiece = true;
    state.taker = players[0];
    state.setPieceType = e_SetPiece.e_SetPiece_ThrowIn;
    let s = probe.Sample(10);
    expect(s).toMatchObject({ live: true, openPlay: false, setPiece: 'throwin' });
    state.taker = players[1];
    expect(probe.Sample(10).setPiece).toBe(null);
    state.paused = true;
    s = probe.Sample(10);
    expect(s.live).toBe(false);
    state.paused = false;
    expect(probe.Sample(10, true).live).toBe(false);
    state.inPlay = false;
    expect(probe.Sample(10).live).toBe(false);
  });

  it('maps animations and set pieces', () => {
    expect(BallTouchOf(e_FunctionType.e_FunctionType_LongPass)).toBe('through');
    expect(BallTouchOf(e_FunctionType.e_FunctionType_HighPass)).toBe('high');
    expect(BallTouchOf(e_FunctionType.e_FunctionType_BallControl)).toBe(null);
    expect(SetPieceKindOf(e_SetPiece.e_SetPiece_KickOff)).toBe('kickoff');
    expect(SetPieceKindOf(e_SetPiece.e_SetPiece_Corner)).toBe('corner');
    expect(SetPieceKindOf(e_SetPiece.e_SetPiece_None)).toBe(null);
  });
});

// ----- stored progress, request, analytics

describe('tutorial record and request', () => {
  afterEach(() => setAnalyticsProvider(null));

  it('offers the tips until finished, skipped or declined', () => {
    const store = memoryStore();
    expect(ShouldOfferTutorial(store)).toBe(true);
    SaveTutorialRecord({ proTip: true }, store);
    expect(ShouldOfferTutorial(store)).toBe(true);
    SaveTutorialRecord({ state: 'done', steps: 9 }, store);
    expect(ShouldOfferTutorial(store)).toBe(false);
    expect(LoadTutorialRecord(store)).toEqual({ version: 1, state: 'done', steps: 9, proTip: true });
    expect(JSON.parse(store.data[TUTORIAL_STORAGE_KEY])).toMatchObject({ state: 'done' });
  });

  it('survives broken or unavailable storage', () => {
    expect(LoadTutorialRecord(memoryStore({ [TUTORIAL_STORAGE_KEY]: '{oops' }))).toEqual({ version: 1 });
    expect(LoadTutorialRecord(memoryStore({ [TUTORIAL_STORAGE_KEY]: '{"state":"bogus","steps":"x"}' }))).toEqual({ version: 1 });
    const throwing: KeyValueStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(ShouldOfferTutorial(throwing)).toBe(true);
    expect(() => SaveTutorialRecord({ state: 'done' }, throwing)).not.toThrow();
    expect(ShouldOfferTutorial(null)).toBe(true);
  });

  it('records "No thanks" and reports it', () => {
    const events: [string, AnalyticsProps | undefined][] = [];
    setAnalyticsProvider((e, p) => events.push([e, p]));
    const store = memoryStore();
    DeclineTutorial(store);
    expect(LoadTutorialRecord(store).state).toBe('skipped');
    expect(events).toEqual([['tutorial_done', { skipped: true, steps: 0, via: 'offer', source: 'first_match' }]]);
  });

  it('passes the request through the session options', () => {
    const options: MatchSessionOptions = { homeTeamDatabaseID: 1, awayTeamDatabaseID: 2, sides: [{ controllerID: 0, side: 1 }] };
    expect(TutorialRequestOf(options)).toBe(null);
    const withTips = WithTutorial(options, 'how_to_play');
    expect(withTips).toBe(options);
    expect(TutorialRequestOf(options)).toEqual({ source: 'how_to_play' });
    expect(FirstHuman(options.sides)).toEqual({ controllerID: 0, teamID: 1 });
    expect(FirstHuman([{ controllerID: 0, side: 0 }, { controllerID: 1, side: -1 }])).toEqual({ controllerID: 1, teamID: 0 });
    expect(FirstHuman([{ controllerID: 0, side: 0 }])).toBe(null);
  });
});

// ----- labels

function fakeDeviceOf(type: e_HIDeviceType, identifier: string): IHIDevice {
  return { GetDeviceType: () => type, GetIdentifier: () => identifier } as unknown as IHIDevice;
}

describe('control labels', () => {
  it('shows the real (rebound) keys', () => {
    const custom: Partial<Record<e_ButtonFunction, string>> = { [F.e_ButtonFunction_ShortPass]: 'KeyJ', [F.e_ButtonFunction_Up]: 'KeyW' };
    const labels = KeyboardLabels((f) => custom[f] ?? ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyZ', 'KeyE', 'KeyC', 'Backspace', 'Escape'][f]);
    expect(labels.kind).toBe('keyboard');
    expect(labels.Button(F.e_ButtonFunction_ShortPass).text).toBe('J');
    expect(labels.Move().map((l) => l.text)).toEqual(['←', 'W', '↓', '→']);
    expect(labels.aim).toBe('the direction keys');
    const pass = TUTORIAL_STEPS.find((s) => s.id === 'pass')!;
    expect(StepDetail(pass, labels)).toBe('Aim with the direction keys, then tap');
    expect(StepControls(pass, labels).map((l) => l.text)).toEqual(['J']);
    const defaults = KeyboardLabels((f) => ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'KeyW', 'KeyA', 'KeyS', 'KeyD'][f] ?? 'KeyQ');
    expect(defaults.aim).toBe('the arrow keys');
    expect(defaults.Button(F.e_ButtonFunction_Shot).text).toBe('D');
  });

  it('shows pad buttons and touch buttons', () => {
    const pad = GamepadLabels();
    expect(pad.Button(F.e_ButtonFunction_ShortPass)).toEqual({ text: 'A', className: 'pad pad-a' });
    expect(pad.Button(F.e_ButtonFunction_Sliding)).toEqual({ text: 'B', className: 'pad pad-b' });
    expect(pad.Button(F.e_ButtonFunction_Switch).text).toBe('LB');
    expect(pad.Button(F.e_ButtonFunction_Sprint).text).toBe('RB');
    expect(pad.Move()[0].text).toBe('Left stick');
    // touch: the label the on-screen button shows for that action
    const touch = TouchLabels();
    for (const f of [F.e_ButtonFunction_ShortPass, F.e_ButtonFunction_Pressure, F.e_ButtonFunction_Sliding, F.e_ButtonFunction_Shot]) {
      const button = touchButtonLayout.find((b) => b.functions.includes(f))!;
      expect(touch.Button(f)).toEqual({ text: button.label, className: `touch touch-${button.id}` });
    }
    expect(touch.Button(F.e_ButtonFunction_ShortPass).text).toBe('Pass');
    expect(touch.Button(F.e_ButtonFunction_Shot).text).toBe('Shoot');
    expect(touch.Button(F.e_ButtonFunction_Dribble).text).toBe('?');
    // every step has a control on every kind of controller
    for (const labels of [pad, touch]) for (const step of TUTORIAL_STEPS) expect(StepControls(step, labels).every((l) => l.text !== '?')).toBe(true);
  });

  it('picks the labels for the controller', () => {
    expect(ControlKindOf(fakeDeviceOf(e_HIDeviceType.e_HIDeviceType_Keyboard, 'touch'))).toBe('touch');
    expect(ControlKindOf(fakeDeviceOf(e_HIDeviceType.e_HIDeviceType_Gamepad, 'Pad #0'))).toBe('gamepad');
    expect(ControlKindOf(fakeDeviceOf(e_HIDeviceType.e_HIDeviceType_Keyboard, 'keyboard'))).toBe('keyboard');
    expect(ControlKindOf(null)).toBe('keyboard');
    expect(LabelsFor(fakeDeviceOf(e_HIDeviceType.e_HIDeviceType_Keyboard, 'touch')).kind).toBe('touch');
    expect(LabelsFor(fakeDeviceOf(e_HIDeviceType.e_HIDeviceType_Gamepad, 'Pad #0')).Button(F.e_ButtonFunction_Shot).text).toBe('X');
  });

  it('picks a skip key the match does not use', () => {
    expect(SkipKeyCode(new Set(['KeyW', 'KeyS']))).toBe('KeyT');
    expect(SkipKeyCode(new Set(['KeyT', 'KeyH']))).toBe('KeyK');
    expect(SkipKeyCode(new Set(['KeyT', 'KeyH', 'KeyK', 'KeyP']))).toBe(null);
  });
});
