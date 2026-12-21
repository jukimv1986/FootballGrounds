// Adaptive render resolution for phones and weak laptops (new code). Watches the frame times of a
// running match and walks a ladder of quality "rungs" (render scale + shadow map size) down when
// frames are slow and back up when there is headroom:
//
//   rung 0: scale 1 (the quality preset's capped pixel ratio), full shadow map
//   rung 1: scale 1, shadow map halved          (barely visible, cheaper shadow pass)
//   rung 2+: scale 0.9, 0.8, ... down to the readable minimum, shadow map halved
//
// Decisions are made per window (~1 s of frames, after a short settle time following every change,
// so a resize hitch or shader warm-up never counts):
//  - slow windows (mean frame interval > budget * slowRatio) twice in a row (once when very slow):
//    one rung down (two when very slow), unless the main thread is busy for most of the frame (CPU
//    bound: a lower resolution would not help). Consecutive steps down form a "descent"; if the
//    descent reaches the bottom (or a few rungs) without making frames measurably faster, the frames
//    are not limited by fill rate (CPU bound, or a browser frame limit like iOS Low Power Mode's
//    30 fps): it is undone and no step down is tried for a while (exponential backoff).
//  - good windows (mean <= budget * goodRatio) in a row: probe one rung up. Unless the next window
//    is good too, the probe is reverted and the next probe waits twice as long (up to ~1 min), so
//    the scale settles instead of oscillating; a probe that holds halves the wait again.
//  - anything in between holds the current rung (hysteresis band).
//
// The controller itself (StepAdaptive) is a pure function of (state, frame sample, config) so it is
// unit tested with synthetic frame times (tests/adaptive.test.ts); AdaptiveResolution wraps it for
// src/app/boot.ts and keeps the per-match summary for analytics.

export interface AdaptiveConfig {
  /** frame budget, ms (1000 / 60: the game aims for 60 fps; faster displays are not chased) */
  targetFrame_ms: number;
  /** lowest render scale (readable minimum) and highest (1 = the preset's capped pixel ratio) */
  minScale: number;
  maxScale: number;
  /** scale step between rungs */
  step: number;
  /** how many shadow map halvings the ladder may use (0 = never touch shadows) */
  maxShadowReduction: number;
  /** frames are averaged over windows of at least this long ... */
  window_ms: number;
  /** ... and this many frames */
  minWindowFrames: number;
  /** frames ignored after a change (buffer reallocation, warm-up) */
  settle_ms: number;
  /** frames ignored when (re)starting (match start: shader compilation, first uploads) */
  warmup_ms: number;
  /**
   * hitches (tab switch, GC, loading) restart the window: a sample longer than maxSample_ms that is
   * also hitchRatio times the usual frame time, or any sample longer than maxHitch_ms. (On a device
   * that is simply that slow every frame is long, and those count.)
   */
  maxSample_ms: number;
  hitchRatio: number;
  maxHitch_ms: number;
  /** slow: mean interval > target * slowRatio (1.2: below 50 fps at a 60 fps target) */
  slowRatio: number;
  /** good: mean interval <= target * goodRatio (1.1: ~55 fps or better) */
  goodRatio: number;
  /** very slow (two rungs at once, no confirmation): mean interval > target * verySlowRatio */
  verySlowRatio: number;
  /** slow windows in a row before the first step down (filters one-off spikes) */
  slowWindowsToStep: number;
  /** CPU bound: main-thread work >= this fraction of the frame interval */
  cpuBoundRatio: number;
  /** a descent must make frames at least this much faster (fraction) to be kept */
  minGain: number;
  /** most rungs one descent may go down before it must show a gain */
  maxDescentRungs: number;
  /** good windows in a row before probing a rung up; doubles after every failed probe up to the max */
  probeAfterWindows: number;
  maxProbeAfterWindows: number;
  /** windows without stepping down after an ineffective descent; doubles each time up to the max */
  blockAfterIneffective: number;
  maxBlockWindows: number;
}

export const DEFAULT_ADAPTIVE_CONFIG: Readonly<AdaptiveConfig> = {
  targetFrame_ms: 1000 / 60,
  minScale: 0.6,
  maxScale: 1,
  step: 0.1,
  maxShadowReduction: 1,
  window_ms: 1000,
  minWindowFrames: 4,
  settle_ms: 300,
  warmup_ms: 1500,
  maxSample_ms: 250,
  hitchRatio: 3,
  maxHitch_ms: 1000,
  slowRatio: 1.2,
  goodRatio: 1.1,
  verySlowRatio: 1.75,
  slowWindowsToStep: 2,
  cpuBoundRatio: 0.85,
  minGain: 0.06,
  maxDescentRungs: 4,
  probeAfterWindows: 4,
  maxProbeAfterWindows: 64,
  blockAfterIneffective: 15,
  maxBlockWindows: 240,
};

/** smallest drawing buffer height (device pixels) the controller may go down to */
export const MIN_READABLE_HEIGHT_PX = 300;

/** lowest render scale for a canvas: never below 0.6, nor below MIN_READABLE_HEIGHT_PX tall (1 if the canvas is smaller) */
export function MinRenderScale(cssHeight: number, basePixelRatio: number, floor = 0.6): number {
  const height = cssHeight * basePixelRatio;
  if (!(height > 0)) return 1;
  return Round(Math.min(1, Math.max(floor, MIN_READABLE_HEIGHT_PX / height)));
}

export interface AdaptiveLevel {
  /** render scale on top of the preset's pixel ratio */
  scale: number;
  /** shadow map halvings */
  shadowReduction: number;
}

export interface FrameSample {
  /** time since the previous rendered frame, ms */
  interval_ms: number;
  /** main-thread work in this frame (simulation steps, skinning, render submission), ms */
  cpu_ms: number;
}

export interface AdaptiveState extends AdaptiveLevel {
  /** time left before samples count (after a change or a restart), ms */
  settle_ms: number;
  /** current window */
  win_ms: number;
  winFrames: number;
  winCpu_ms: number;
  /** mean frame interval of the last complete window, ms (0 = none yet) */
  lastMean_ms: number;
  goodWindows: number;
  slowWindows: number;
  /** good windows needed before the next probe up */
  probeAfter: number;
  /** windows left in which no step down is tried */
  downBlocked: number;
  /** next block length after an ineffective descent */
  nextBlock: number;
  /** the probe up being evaluated in the next window */
  probe: AdaptiveLevel | null;
  /** the descent in progress: where it started and the frame time there */
  descent: { from: AdaptiveLevel; before_ms: number; rungs: number } | null;
  /** level changes so far */
  changes: number;
  /** why the last decision was taken (debugging / automation) */
  reason: string;
}

function Round(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** the rungs for a config, best first */
export function BuildLadder(config: AdaptiveConfig): AdaptiveLevel[] {
  const max = Math.max(config.minScale, config.maxScale);
  const ladder: AdaptiveLevel[] = [{ scale: Round(max), shadowReduction: 0 }];
  const shadow = Math.max(0, Math.floor(config.maxShadowReduction));
  for (let r = 1; r <= shadow; r++) ladder.push({ scale: Round(max), shadowReduction: r });
  let scale = max;
  while (scale > config.minScale + 1e-6) {
    // next grid step below; a sliver above the minimum is skipped (a resize that gains almost nothing)
    let next = Round(Math.floor((scale - config.step * 0.5) / config.step + 1e-9) * config.step);
    if (next < config.minScale + config.step * 0.5) next = config.minScale;
    scale = Round(next);
    ladder.push({ scale, shadowReduction: shadow });
  }
  return ladder;
}

/** index of the rung closest to a level (same scale first, then the closest shadow setting) */
export function RungIndex(ladder: readonly AdaptiveLevel[], level: AdaptiveLevel): number {
  let best = 0;
  let bestCost = Infinity;
  for (let i = 0; i < ladder.length; i++) {
    const cost = Math.abs(ladder[i].scale - level.scale) * 1000 + Math.abs(ladder[i].shadowReduction - level.shadowReduction);
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

export function CreateAdaptiveState(config: AdaptiveConfig = DEFAULT_ADAPTIVE_CONFIG, level?: AdaptiveLevel): AdaptiveState {
  const ladder = BuildLadder(config);
  const start = level ? ladder[RungIndex(ladder, level)] : ladder[0];
  return {
    scale: start.scale,
    shadowReduction: start.shadowReduction,
    settle_ms: config.warmup_ms,
    win_ms: 0,
    winFrames: 0,
    winCpu_ms: 0,
    lastMean_ms: 0,
    goodWindows: 0,
    slowWindows: 0,
    probeAfter: config.probeAfterWindows,
    downBlocked: 0,
    nextBlock: config.blockAfterIneffective,
    probe: null,
    descent: null,
    changes: 0,
    reason: 'start',
  };
}

/** drops the current window and waits settle_ms before measuring again (keeps the level and the backoffs) */
export function RestartWindow(state: AdaptiveState, settle_ms: number): AdaptiveState {
  return { ...state, settle_ms: Math.max(state.settle_ms, settle_ms), win_ms: 0, winFrames: 0, winCpu_ms: 0, slowWindows: 0, probe: null, descent: null };
}

function MoveTo(state: AdaptiveState, level: AdaptiveLevel, reason: string, config: AdaptiveConfig): AdaptiveState {
  const changed = level.scale !== state.scale || level.shadowReduction !== state.shadowReduction;
  return {
    ...state,
    scale: level.scale,
    shadowReduction: level.shadowReduction,
    settle_ms: changed ? config.settle_ms : state.settle_ms,
    changes: state.changes + (changed ? 1 : 0),
    reason,
  };
}

/** a frame far longer than the usual ones (see AdaptiveConfig.maxSample_ms) */
export function IsHitch(state: AdaptiveState, interval_ms: number, config: AdaptiveConfig = DEFAULT_ADAPTIVE_CONFIG): boolean {
  if (!(interval_ms > 0) || interval_ms > config.maxHitch_ms) return true;
  if (interval_ms <= config.maxSample_ms) return false;
  const usual = state.winFrames >= 4 ? state.win_ms / state.winFrames : state.lastMean_ms;
  return usual > 0 && interval_ms > usual * config.hitchRatio;
}

/** one rendered frame: returns the next state (its scale / shadowReduction may have changed) */
export function StepAdaptive(state: AdaptiveState, sample: FrameSample, config: AdaptiveConfig = DEFAULT_ADAPTIVE_CONFIG): AdaptiveState {
  // keep the level on the ladder when the bounds change (rotation, resize, quality change)
  const min = Math.min(config.minScale, config.maxScale);
  if (state.scale < min - 1e-6 || state.scale > config.maxScale + 1e-6 || state.shadowReduction > config.maxShadowReduction) {
    const ladder = BuildLadder(config);
    const rung = ladder[RungIndex(ladder, { scale: Math.min(config.maxScale, Math.max(min, state.scale)), shadowReduction: Math.min(state.shadowReduction, config.maxShadowReduction) })];
    return RestartWindow(MoveTo(state, rung, 'bounds', config), config.settle_ms);
  }

  const interval = sample.interval_ms;
  if (IsHitch(state, interval, config)) return RestartWindow({ ...state, reason: 'hitch' }, config.settle_ms);
  if (state.settle_ms > 0) return { ...state, settle_ms: state.settle_ms - interval };

  const win_ms = state.win_ms + interval;
  const winFrames = state.winFrames + 1;
  const winCpu_ms = state.winCpu_ms + Math.max(0, sample.cpu_ms || 0);
  if (win_ms < config.window_ms || winFrames < config.minWindowFrames) return { ...state, win_ms, winFrames, winCpu_ms };

  const mean = win_ms / winFrames;
  const cpu = winCpu_ms / winFrames;
  return Decide({ ...state, win_ms: 0, winFrames: 0, winCpu_ms: 0, lastMean_ms: mean }, mean, cpu, config);
}

function Decide(s: AdaptiveState, mean: number, cpu: number, config: AdaptiveConfig): AdaptiveState {
  const target = config.targetFrame_ms;
  const slow = mean > target * config.slowRatio;
  const good = mean <= target * config.goodRatio;
  const current: AdaptiveLevel = { scale: s.scale, shadowReduction: s.shadowReduction };
  const ladder = BuildLadder(config);
  const index = RungIndex(ladder, current);
  if (s.downBlocked > 0) s.downBlocked--;

  // 1. the probe up of the previous window
  const probe = s.probe;
  s.probe = null;
  if (probe) {
    if (!good) {
      s.goodWindows = 0;
      s.slowWindows = 0;
      s.probeAfter = Math.min(config.maxProbeAfterWindows, s.probeAfter * 2);
      return MoveTo(s, probe, 'probe failed', config);
    }
    s.probeAfter = Math.max(config.probeAfterWindows, Math.floor(s.probeAfter / 2));
  }

  // 2. the descent in progress: did going down make frames faster?
  const descent = s.descent;
  if (descent) {
    if (mean <= descent.before_ms * (1 - config.minGain) || !slow) {
      // it helped (or frames are fine now): keep this level; a further descent starts from here
      s.descent = null;
    } else if (index >= ladder.length - 1 || descent.rungs >= config.maxDescentRungs) {
      // no gain all the way down: not fill-rate bound. Undo, and don't try again for a while
      s.descent = null;
      s.goodWindows = 0;
      s.downBlocked = s.nextBlock;
      s.nextBlock = Math.min(config.maxBlockWindows, s.nextBlock * 2);
      return MoveTo(s, descent.from, 'ineffective', config);
    }
  }

  if (slow) {
    s.goodWindows = 0;
    s.slowWindows++;
    if (cpu >= mean * config.cpuBoundRatio) return { ...s, descent: null, reason: 'cpu bound' };
    if (s.downBlocked > 0) return { ...s, reason: 'blocked' };
    if (index >= ladder.length - 1) return { ...s, reason: 'floor' };
    const verySlow = mean > target * config.verySlowRatio;
    if (!verySlow && s.descent === null && s.slowWindows < config.slowWindowsToStep) return { ...s, reason: 'slow?' };
    const rungs = verySlow ? 2 : 1;
    const next = ladder[Math.min(ladder.length - 1, index + rungs)];
    s.descent = s.descent ? { ...s.descent, rungs: s.descent.rungs + rungs } : { from: current, before_ms: mean, rungs };
    return MoveTo(s, next, 'slow', config);
  }

  s.slowWindows = 0;
  if (good) {
    s.goodWindows++;
    if (s.goodWindows >= s.probeAfter && index > 0) {
      s.goodWindows = 0;
      s.probe = current;
      return MoveTo(s, ladder[index - 1], 'probe', config);
    }
    return { ...s, reason: index > 0 ? 'good' : 'top' };
  }

  // between good and slow: hold
  s.goodWindows = 0;
  return { ...s, reason: 'hold' };
}

// ----- runtime wrapper

export interface AdaptiveSummary extends AdaptiveLevel {
  /** seconds measured */
  seconds: number;
  /** average frame rate over the measured time */
  fps: number;
  /** level changes */
  changes: number;
}

/** the controller as used by the app: state, bounds and the per-match summary */
export class AdaptiveResolution {
  protected config: AdaptiveConfig;
  protected state: AdaptiveState;
  protected enabled = true;
  /** ms spent per level this match ("scale/shadow" -> ms) */
  protected timeAtLevel = new Map<string, number>();
  protected levelKey = '';
  protected measured_ms = 0;
  protected frames = 0;
  protected changesAtStart = 0;

  constructor(config: Partial<AdaptiveConfig> = {}) {
    this.config = { ...DEFAULT_ADAPTIVE_CONFIG, ...config };
    this.state = CreateAdaptiveState(this.config);
  }

  IsEnabled(): boolean {
    return this.enabled;
  }

  /** disabled: the level goes back to the top rung and stays there */
  SetEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.state = CreateAdaptiveState(this.config);
    this.levelKey = '';
  }

  GetLevel(): AdaptiveLevel {
    return this.enabled ? { scale: this.state.scale, shadowReduction: this.state.shadowReduction } : { scale: this.config.maxScale, shadowReduction: 0 };
  }

  GetState(): Readonly<AdaptiveState> {
    return this.state;
  }

  GetConfig(): Readonly<AdaptiveConfig> {
    return this.config;
  }

  /** changes config values (e.g. the scale bounds for the current canvas); the level follows on the next Update */
  Configure(config: Partial<AdaptiveConfig>): void {
    let changed = false;
    for (const key of Object.keys(config) as (keyof AdaptiveConfig)[]) {
      const value = config[key];
      if (value !== undefined && this.config[key] !== value) {
        this.config[key] = value;
        changed = true;
      }
    }
    // a probe or descent measured against the old bounds is void
    if (changed && (this.state.probe !== null || this.state.descent !== null)) this.state = RestartWindow(this.state, this.config.settle_ms);
  }

  /** start of a match (or resuming from a pause): measure again after the warm-up, keeping the level */
  Restart(settle_ms = this.config.warmup_ms): void {
    this.state = RestartWindow(this.state, settle_ms);
  }

  /** feeds one rendered frame; returns the new level when it changed, else null */
  Update(sample: FrameSample): AdaptiveLevel | null {
    if (!this.enabled) return null;
    const before = this.state;
    this.state = StepAdaptive(before, sample, this.config);
    if (!IsHitch(before, sample.interval_ms, this.config)) {
      if (!this.levelKey) this.levelKey = `${before.scale}/${before.shadowReduction}`;
      this.timeAtLevel.set(this.levelKey, (this.timeAtLevel.get(this.levelKey) ?? 0) + sample.interval_ms);
      this.measured_ms += sample.interval_ms;
      this.frames++;
    }
    if (this.state.scale !== before.scale || this.state.shadowReduction !== before.shadowReduction) {
      this.levelKey = '';
      return this.GetLevel();
    }
    return null;
  }

  /** begins a new per-match summary */
  BeginMatch(): void {
    this.timeAtLevel.clear();
    this.measured_ms = 0;
    this.frames = 0;
    this.changesAtStart = this.state.changes;
    this.Restart();
  }

  /** the level the match spent most time at ("settled"), the average fps and the number of changes */
  Summary(): AdaptiveSummary {
    let bestKey = '';
    let best = -1;
    for (const [key, ms] of this.timeAtLevel) {
      if (ms > best) {
        best = ms;
        bestKey = key;
      }
    }
    const [scale, shadow] = bestKey ? bestKey.split('/').map(Number) : [this.state.scale, this.state.shadowReduction];
    return {
      scale,
      shadowReduction: shadow,
      seconds: this.measured_ms / 1000,
      fps: this.measured_ms > 0 ? (this.frames * 1000) / this.measured_ms : 0,
      changes: this.state.changes - this.changesAtStart,
    };
  }
}
