// Adaptive resolution controller (src/app/adaptiveresolution.ts) and frame pacing
// (src/game/framepacer.ts), driven with synthetic frame times from a simple device model.
import { describe, expect, it } from 'vitest';
import {
  AdaptiveResolution,
  BuildLadder,
  CreateAdaptiveState,
  DEFAULT_ADAPTIVE_CONFIG,
  IsHitch,
  MinRenderScale,
  StepAdaptive,
  type AdaptiveConfig,
  type AdaptiveLevel,
  type AdaptiveState,
} from '../src/app/adaptiveresolution';
import { EstimateRefreshInterval, FramePacer, RefreshesPerFrame } from '../src/game/framepacer';
import { GameLoop, GetFrameRateCap, SetFrameRateCap } from '../src/game/gameloop';

const config: AdaptiveConfig = { ...DEFAULT_ADAPTIVE_CONFIG };
const VSYNC = 1000 / 60;

interface Device {
  /** GPU time at scale 1, full shadows, ms */
  gpu_ms: number | ((t_ms: number) => number);
  /** main-thread time per frame, ms */
  cpu_ms?: number;
  /** fraction of the GPU time in the shadow pass (halving the map saves 3/4 of it) */
  shadowShare?: number;
  /** browser frame limit (e.g. iOS Low Power Mode: 30) */
  limitFps?: number;
}

/** frame interval of a device at a level: vsync-quantized max(CPU, GPU) */
function FrameInterval(device: Device, level: AdaptiveLevel, t_ms: number): number {
  const base = typeof device.gpu_ms === 'function' ? device.gpu_ms(t_ms) : device.gpu_ms;
  const shadowShare = device.shadowShare ?? 0.15;
  const shadow = base * shadowShare * (level.shadowReduction > 0 ? 0.25 : 1);
  const gpu = base * (1 - shadowShare) * level.scale * level.scale + shadow;
  let work = Math.max(gpu, device.cpu_ms ?? 3);
  if (device.limitFps) work = Math.max(work, 1000 / device.limitFps - 0.5);
  return Math.ceil(work / VSYNC - 1e-6) * VSYNC;
}

interface Run {
  state: AdaptiveState;
  /** level after every second */
  timeline: AdaptiveLevel[];
  changes: number;
}

function Simulate(device: Device, seconds: number, cfg: AdaptiveConfig = config, start?: AdaptiveState): Run {
  let state = start ?? CreateAdaptiveState(cfg);
  let t = 0;
  let nextMark = 1000;
  const timeline: AdaptiveLevel[] = [];
  while (t < seconds * 1000) {
    const interval = FrameInterval(device, state, t);
    state = StepAdaptive(state, { interval_ms: interval, cpu_ms: device.cpu_ms ?? 3 }, cfg);
    t += interval;
    while (t >= nextMark) {
      timeline.push({ scale: state.scale, shadowReduction: state.shadowReduction });
      nextMark += 1000;
    }
  }
  return { state, timeline, changes: state.changes };
}

/** level changes within the last `seconds` of a run */
function ChangesInTail(run: Run, seconds: number): number {
  const tail = run.timeline.slice(-seconds);
  let changes = 0;
  for (let i = 1; i < tail.length; i++) if (tail[i].scale !== tail[i - 1].scale || tail[i].shadowReduction !== tail[i - 1].shadowReduction) changes++;
  return changes;
}

describe('adaptive resolution ladder', () => {
  it('goes from full scale + shadows to the minimum in 0.1 steps, shadows first', () => {
    expect(BuildLadder(config)).toEqual([
      { scale: 1, shadowReduction: 0 },
      { scale: 1, shadowReduction: 1 },
      { scale: 0.9, shadowReduction: 1 },
      { scale: 0.8, shadowReduction: 1 },
      { scale: 0.7, shadowReduction: 1 },
      { scale: 0.6, shadowReduction: 1 },
    ]);
  });

  it('skips a sliver above a raised minimum', () => {
    const scales = BuildLadder({ ...config, minScale: 0.67 }).map((l) => l.scale);
    expect(scales).toEqual([1, 1, 0.9, 0.8, 0.67]);
  });

  it('keeps a readable minimum height', () => {
    // phone landscape at Low (pixel ratio 1): 390 css px tall -> no lower than 300 px
    expect(MinRenderScale(390, 1)).toBeCloseTo(300 / 390, 3);
    // Medium on the same phone (1.5): 585 px tall -> the 0.6 floor
    expect(MinRenderScale(390, 1.5)).toBe(0.6);
    // tiny canvas: never scaled down
    expect(MinRenderScale(250, 1)).toBe(1);
  });
});

describe('adaptive resolution controller', () => {
  it('stays at the top on a fast device', () => {
    const run = Simulate({ gpu_ms: 8 }, 60);
    expect(run.state.scale).toBe(1);
    expect(run.state.shadowReduction).toBe(0);
    expect(run.changes).toBe(0);
  });

  it('ignores the warm-up and single hitches', () => {
    let state = CreateAdaptiveState(config);
    // shader compilation at match start: a few very long frames, then normal ones
    for (const interval of [400, 300, 120, 90, 60]) state = StepAdaptive(state, { interval_ms: interval, cpu_ms: 5 }, config);
    for (let i = 0; i < 300; i++) state = StepAdaptive(state, { interval_ms: i % 120 === 60 ? 300 : VSYNC, cpu_ms: 5 }, config);
    expect(state.scale).toBe(1);
    expect(state.changes).toBe(0);
  });

  it('steps down on a GPU-bound device and settles at a level that holds 60 fps', () => {
    // 1.0 -> needs ~24 ms of GPU: 0.8 fits the budget (24 * 0.85 * 0.64 + 24 * 0.15 * 0.25 = 14 ms)
    const run = Simulate({ gpu_ms: 24 }, 120);
    expect(run.state.scale).toBeLessThan(1);
    expect(run.state.scale).toBeGreaterThanOrEqual(0.7);
    expect(run.state.shadowReduction).toBe(1);
    // it got there quickly: within ~5 s it is below full scale
    expect(run.timeline[5].scale).toBeLessThan(1);
    // and runs at 60 fps there
    expect(FrameInterval({ gpu_ms: 24 }, run.state, 0)).toBeCloseTo(VSYNC, 3);
  });

  it('does not oscillate: probes up get rarer when they fail', () => {
    // 0.9 + half shadows just fails the budget (~17.1 ms), 0.8 holds: probes from 0.8 to 0.9 keep failing
    const device: Device = { gpu_ms: 23.5 };
    const run = Simulate(device, 600);
    expect(run.state.scale).toBe(0.8);
    // in the last 5 minutes the level changed rarely (failed probes go out up to ~1 min apart)
    expect(ChangesInTail(run, 300)).toBeLessThanOrEqual(12);
    expect(run.state.probeAfter).toBeGreaterThanOrEqual(32);
  });

  it('comes back up when the load goes away (e.g. after thermal throttling)', () => {
    const device: Device = { gpu_ms: (t) => (t < 30_000 ? 30 : 9) };
    const run = Simulate(device, 120);
    expect(run.timeline[25].scale).toBeLessThan(1);
    expect(run.state.scale).toBe(1);
    expect(run.state.shadowReduction).toBe(0);
  });

  it('does not touch the resolution when the main thread is the bottleneck', () => {
    // 31 ms of simulation + skinning per frame: 30 fps whatever the resolution
    const run = Simulate({ gpu_ms: 6, cpu_ms: 31 }, 60);
    expect(run.state.scale).toBe(1);
    expect(run.state.shadowReduction).toBe(0);
    expect(run.state.reason).toBe('cpu bound');
  });

  it('undoes a descent that gains nothing (browser 30 fps limit) and backs off', () => {
    const device: Device = { gpu_ms: 8, limitFps: 30 };
    const run = Simulate(device, 300);
    // mostly at full quality: the ineffective descents are undone and tried less and less often
    const atTop = run.timeline.filter((l) => l.scale === 1 && l.shadowReduction === 0).length;
    expect(atTop / run.timeline.length).toBeGreaterThan(0.85);
    expect(run.state.nextBlock).toBeGreaterThan(config.blockAfterIneffective);
  });

  it('goes all the way down on a very slow GPU but never below the minimum', () => {
    const run = Simulate({ gpu_ms: 120 }, 60);
    expect(run.state.scale).toBe(config.minScale);
    expect(run.state.shadowReduction).toBe(1);
    expect(Math.min(...run.timeline.map((l) => l.scale))).toBe(config.minScale);
  });

  it('adapts on a device where every frame is long (a long frame is only a hitch among short ones)', () => {
    const run = Simulate({ gpu_ms: 350 }, 60);
    expect(run.state.scale).toBe(config.minScale);
    let state = Simulate({ gpu_ms: 8 }, 5).state;
    expect(IsHitch(state, 300, config)).toBe(true);
    expect(IsHitch(state, 30, config)).toBe(false);
    state = Simulate({ gpu_ms: 350 }, 5).state;
    expect(IsHitch(state, 400, config)).toBe(false);
    expect(IsHitch(state, 1500, config)).toBe(true);
  });

  it('moves the level onto the ladder when the bounds change (rotation)', () => {
    let state = Simulate({ gpu_ms: 120 }, 30).state;
    expect(state.scale).toBe(0.6);
    const portrait = { ...config, minScale: 0.75 };
    state = StepAdaptive(state, { interval_ms: VSYNC, cpu_ms: 3 }, portrait);
    expect(state.scale).toBe(0.75);
    expect(state.settle_ms).toBeGreaterThan(0);
  });
});

describe('AdaptiveResolution (runtime wrapper)', () => {
  it('reports changes and summarizes the settled level of a match', () => {
    const adaptive = new AdaptiveResolution();
    adaptive.BeginMatch();
    const levels: AdaptiveLevel[] = [];
    let t = 0;
    while (t < 90_000) {
      const level = adaptive.GetLevel();
      const interval = FrameInterval({ gpu_ms: 24 }, level, t);
      const changed = adaptive.Update({ interval_ms: interval, cpu_ms: 3 });
      if (changed) levels.push(changed);
      t += interval;
    }
    expect(levels.length).toBeGreaterThan(0);
    const summary = adaptive.Summary();
    expect(summary.scale).toBe(adaptive.GetLevel().scale);
    expect(summary.seconds).toBeGreaterThan(80);
    expect(summary.fps).toBeGreaterThan(50);
  });

  it('stays at the top while disabled', () => {
    const adaptive = new AdaptiveResolution();
    adaptive.SetEnabled(false);
    for (let i = 0; i < 600; i++) expect(adaptive.Update({ interval_ms: 50, cpu_ms: 3 })).toBeNull();
    expect(adaptive.GetLevel()).toEqual({ scale: 1, shadowReduction: 0 });
  });
});

describe('frame pacing', () => {
  it('renders every n-th refresh, only in whole refreshes', () => {
    expect(RefreshesPerFrame(1000 / 120, 60)).toBe(2);
    expect(RefreshesPerFrame(1000 / 60, 60)).toBe(1);
    expect(RefreshesPerFrame(1000 / 90, 60)).toBe(1);
    expect(RefreshesPerFrame(1000 / 144, 60)).toBe(2);
    expect(RefreshesPerFrame(1000 / 240, 60)).toBe(4);
    expect(RefreshesPerFrame(1000 / 120, 0)).toBe(1);
  });

  it('estimates the refresh from callback intervals', () => {
    expect(EstimateRefreshInterval([8.3, 8.4, 8.3, 16.7, 8.3, 33, 8.4, 0.5])).toBeCloseTo(8.3, 1);
    const sixty = EstimateRefreshInterval([16.6, 16.7, 16.8, 16.7]);
    expect(Math.abs(sixty - 16.67)).toBeLessThan(0.15);
    expect(EstimateRefreshInterval([])).toBeCloseTo(16.67, 1);
  });

  function Rendered(refresh_ms: number, cap: number, callbacks: number): number[] {
    const pacer = new FramePacer();
    const times: number[] = [];
    for (let i = 0; i < callbacks; i++) {
      const now = i * refresh_ms + (i % 3) * 0.3; // a little jitter
      if (pacer.ShouldRender(now, cap)) times.push(now);
    }
    return times;
  }

  it('caps a 120 Hz display at an even 60 fps', () => {
    const times = Rendered(1000 / 120, 60, 1200);
    const late = times.filter((t) => t > 1000);
    const fps = (late.length - 1) / ((late[late.length - 1] - late[0]) / 1000);
    expect(fps).toBeGreaterThan(59);
    expect(fps).toBeLessThan(61);
    // evenly paced: every interval is two refreshes
    for (let i = 1; i < late.length; i++) expect(Math.abs(late[i] - late[i - 1] - 1000 / 60)).toBeLessThan(1);
  });

  it('leaves 60 and 90 Hz displays alone', () => {
    expect(Rendered(1000 / 60, 60, 600).length).toBe(600);
    expect(Rendered(1000 / 90, 60, 900).length).toBe(900);
    expect(Rendered(1000 / 120, 0, 1200).length).toBe(1200);
  });

  it('the loop runs no steps on skipped frames and honours the lowest cap', () => {
    SetFrameRateCap('test-a', 60);
    SetFrameRateCap('test-b', 30);
    expect(GetFrameRateCap()).toBe(30);
    SetFrameRateCap('test-b', null);
    expect(GetFrameRateCap()).toBe(60);

    let now = 0;
    let pending: (() => void) | null = null;
    let ticks = 0;
    let steps = 0;
    const task = { GetPhase: () => undefined, ProcessPhase: () => void steps++, PutPhase: () => void ticks++ };
    const loop = new GameLoop({ task, clock: () => now, requestFrame: (cb) => ((pending = cb), 1), sequenceName: 'pacing-test' });
    loop.Start(true);
    for (let i = 0; i < 240; i++) {
      now += 1000 / 120;
      const cb = pending as (() => void) | null;
      pending = null;
      cb?.();
    }
    loop.Stop();
    SetFrameRateCap('test-a', null);
    expect(GetFrameRateCap()).toBe(0);
    // 2 s at 120 Hz, capped at 60: ~120 rendered frames, and all 200 simulation steps still ran
    expect(ticks).toBeGreaterThanOrEqual(115);
    expect(ticks).toBeLessThanOrEqual(122);
    expect(steps).toBeGreaterThanOrEqual(198);
  });
});
