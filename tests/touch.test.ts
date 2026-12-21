// Touch controls (src/game/hid/touch.ts) and the contextual-label add-on (src/app/addons/touchcontext.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { e_ButtonFunction } from '../src/game/hid/ihidevice';
import { HIDTouch, TouchActionContext, TouchHaptic, TouchLabelForFunction, touchButtonLayout, touchButtons } from '../src/game/hid/touch';
import { TouchContextFilter } from '../src/app/addons/touchcontext';

const F = e_ButtonFunction;

describe('touch button layout', () => {
  it('has one big ball action and one big defending action per big button', () => {
    const big = touchButtons.filter((b) => b.big);
    expect(big.map((b) => b.attack.label).sort()).toEqual(['Pass', 'Shoot']);
    expect(big.map((b) => b.defend.label).sort()).toEqual(['Press', 'Tackle']);
  });

  it('labels every action the keyboard has, once', () => {
    const functions = touchButtonLayout.flatMap((d) => d.functions);
    for (const f of [F.e_ButtonFunction_ShortPass, F.e_ButtonFunction_LongPass, F.e_ButtonFunction_HighPass, F.e_ButtonFunction_Shot, F.e_ButtonFunction_Pressure, F.e_ButtonFunction_Sliding, F.e_ButtonFunction_TeamPressure, F.e_ButtonFunction_KeeperRush, F.e_ButtonFunction_Sprint, F.e_ButtonFunction_Switch]) {
      expect(functions.filter((x) => x === f)).toHaveLength(1);
    }
  });

  it('finds the button and label for a function (tutorials and help)', () => {
    expect(TouchLabelForFunction(F.e_ButtonFunction_Sliding)).toMatchObject({ id: 'shot', label: 'Tackle', context: 'defend' });
    expect(TouchLabelForFunction(F.e_ButtonFunction_Pressure)).toMatchObject({ id: 'pass', label: 'Press' });
    expect(TouchLabelForFunction(F.e_ButtonFunction_HighPass)).toMatchObject({ id: 'lob', label: 'Cross' });
    expect(TouchLabelForFunction(F.e_ButtonFunction_Sprint)).toMatchObject({ id: 'sprint', context: 'both' });
    expect(TouchLabelForFunction(F.e_ButtonFunction_Dribble)).toBeNull();
  });

  it('keeps the attack / defend weighting of the keyboard pairs (the human controller sums them)', () => {
    // HumanController: +0.15 for ShortPass / LongPass / Shot held, -0.15 for Pressure / Sliding / TeamPressure
    const weight = (f: e_ButtonFunction): number =>
      [F.e_ButtonFunction_ShortPass, F.e_ButtonFunction_LongPass, F.e_ButtonFunction_Shot].includes(f)
        ? 0.15
        : [F.e_ButtonFunction_Pressure, F.e_ButtonFunction_Sliding, F.e_ButtonFunction_TeamPressure].includes(f)
          ? -0.15
          : 0;
    const bias = Object.fromEntries(touchButtons.map((b) => [b.id, weight(b.attack.function) + (b.defend.function !== b.attack.function ? weight(b.defend.function) : 0)]));
    // same as the keyboard keys S, D, W, A
    expect(bias).toMatchObject({ pass: 0, shot: 0, through: 0.15, lob: -0.15 });
  });
});

describe('HIDTouch buttons', () => {
  it('a button presses both of its functions; the controller picks the one that applies', () => {
    const touch = new HIDTouch();
    touch.PressButton('shot', true);
    touch.Process();
    expect(touch.GetButton(F.e_ButtonFunction_Shot)).toBe(true);
    expect(touch.GetButton(F.e_ButtonFunction_Sliding)).toBe(true);
    touch.PressButton('shot', false);
    touch.Process();
    expect(touch.GetButton(F.e_ButtonFunction_Shot)).toBe(false);
  });

  it('switches the shown actions with the context', () => {
    const touch = new HIDTouch();
    expect(touch.GetContext()).toBe('attack');
    expect(touch.GetButtonAction('pass')?.label).toBe('Pass');
    touch.SetContext('defend');
    expect(touch.GetButtonAction('pass')?.label).toBe('Press');
    expect(touch.GetButtonAction('shot')?.label).toBe('Tackle');
    expect(touch.GetButtonAction('lob')?.label).toBe('Team press');
    expect(touch.GetButtonAction('sprint')?.label).toBe('Sprint');
  });
});

describe('touch action context', () => {
  it('follows the human controller: ball actions when the player gets there first', () => {
    expect(TouchActionContext({ designated: true, time_ms: 2000, oppTime_ms: 0, ballHeight: 0 })).toBe('attack');
    expect(TouchActionContext({ designated: false, time_ms: 300, oppTime_ms: 900, ballHeight: 0 })).toBe('attack');
    expect(TouchActionContext({ designated: false, time_ms: 900, oppTime_ms: 300, ballHeight: 0 })).toBe('defend');
    // a high ball leans towards ball actions (+0.2): 10% slower still attacks
    expect(TouchActionContext({ designated: false, time_ms: 1100, oppTime_ms: 1000, ballHeight: 2 })).toBe('attack');
    expect(TouchActionContext({ designated: false, time_ms: 1100, oppTime_ms: 1000, ballHeight: 0 })).toBe('defend');
  });

  it('labels only flip once a new context holds for a while', () => {
    const filter = new TouchContextFilter('attack', 5);
    // a loose ball: the raw context flickers
    for (const raw of ['defend', 'attack', 'defend', 'defend', 'attack'] as const) expect(filter.Step(raw)).toBe('attack');
    for (let i = 0; i < 4; i++) expect(filter.Step('defend')).toBe('attack');
    expect(filter.Step('defend')).toBe('defend');
    expect(filter.Step('attack')).toBe('defend');
  });
});

describe('haptics', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is a no-op without navigator.vibrate', () => {
    vi.stubGlobal('navigator', {});
    expect(TouchHaptic('shot')).toBe(false);
  });

  it('pulses briefly where supported', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    expect(TouchHaptic('shot')).toBe(true);
    expect(TouchHaptic('goal')).toBe(true);
    const [shot] = vibrate.mock.calls[0] as unknown as [number];
    const [goal] = vibrate.mock.calls[1] as unknown as [number[]];
    expect(shot).toBeLessThanOrEqual(30);
    expect(goal.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(400);
  });
});
