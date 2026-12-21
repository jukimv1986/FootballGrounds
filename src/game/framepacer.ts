// Frame pacing for the game loop (new code, the C++ scheduler rendered as fast as it could): caps how
// often a frame is rendered by skipping whole animation-frame callbacks, and only ever in whole
// display refreshes so motion stays even. A 120 Hz phone capped at 60 renders every 2nd refresh
// (60 fps); a 90 Hz one keeps rendering every refresh (90 fps) instead of alternating 11 / 22 ms
// frames, which would judder more than it saves.
//
// The display refresh interval is not exposed by browsers, so it is estimated from the callback
// intervals themselves: skipped callbacks are nearly free, so their intervals are the refresh.

/** callback intervals kept for the refresh estimate */
const SAMPLE_COUNT = 32;
/** intervals shorter than this are double callbacks after a stall, not the refresh */
const MIN_INTERVAL_MS = 3;
/** the estimate is clamped to 25 .. 250 Hz */
const MIN_REFRESH_MS = 4;
const MAX_REFRESH_MS = 40;

/**
 * Display refreshes per rendered frame for a frame rate cap: the largest whole number of refreshes
 * whose frame rate stays at or above ~87% of the cap (120 Hz / 60 -> 2, 144 Hz / 60 -> 2 (72 fps),
 * 90 Hz / 60 -> 1, 60 Hz / 60 -> 1, 240 Hz / 60 -> 4). 1 = render every refresh.
 */
export function RefreshesPerFrame(refresh_ms: number, cap_fps: number): number {
  if (!(cap_fps > 0) || !(refresh_ms > 0)) return 1;
  return Math.max(1, Math.floor(1000 / cap_fps / refresh_ms + 0.15));
}

/** the display refresh interval from recent callback intervals: a low percentile, ignoring double callbacks */
export function EstimateRefreshInterval(intervals: readonly number[], fallback_ms = 1000 / 60): number {
  const valid = intervals.filter((d) => d >= MIN_INTERVAL_MS && Number.isFinite(d)).sort((a, b) => a - b);
  if (valid.length < 4) return fallback_ms;
  const estimate = valid[Math.floor(valid.length * 0.2)];
  return Math.min(MAX_REFRESH_MS, Math.max(MIN_REFRESH_MS, estimate));
}

export class FramePacer {
  protected intervals: number[] = [];
  protected next = 0;
  protected callbacks = 0;
  protected refresh_ms = 1000 / 60;
  protected lastCallback_ms = -1;
  protected lastRender_ms = -1;

  /** estimated display refresh interval, ms */
  GetRefreshInterval(): number {
    return this.refresh_ms;
  }

  /**
   * Call on every animation-frame callback; returns whether to render this one. cap_fps <= 0 means
   * no cap (render every callback).
   */
  ShouldRender(now_ms: number, cap_fps: number): boolean {
    if (this.lastCallback_ms >= 0) this.AddInterval(now_ms - this.lastCallback_ms);
    this.lastCallback_ms = now_ms;
    const k = RefreshesPerFrame(this.refresh_ms, cap_fps);
    // half a refresh of tolerance for callback jitter
    if (k > 1 && this.lastRender_ms >= 0 && now_ms - this.lastRender_ms < (k - 0.5) * this.refresh_ms) return false;
    this.lastRender_ms = now_ms;
    return true;
  }

  /** forget the timing history (e.g. after the loop was stopped) */
  Reset(): void {
    this.lastCallback_ms = -1;
    this.lastRender_ms = -1;
  }

  protected AddInterval(interval_ms: number): void {
    // a long gap (tab in the background, a hitch) says nothing about the refresh
    if (interval_ms > 250) return;
    if (this.intervals.length < SAMPLE_COUNT) this.intervals.push(interval_ms);
    else this.intervals[this.next] = interval_ms;
    this.next = (this.next + 1) % SAMPLE_COUNT;
    // re-estimate every few callbacks (the sort is cheap but needn't run 120 times a second)
    if (++this.callbacks % 8 === 0 || this.intervals.length <= 8) this.refresh_ms = EstimateRefreshInterval(this.intervals, this.refresh_ms);
  }
}
