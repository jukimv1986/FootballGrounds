import { describe, expect, it, vi } from 'vitest';
import type { GoalClip } from '../src/app/clips';
import {
  CachedVerticalClip,
  IsAbortError,
  LANDSCAPE_OVERLAY_STRIP,
  MakeVerticalClip,
  VERTICAL_HEIGHT,
  VERTICAL_WIDTH,
  VerticalClipFileName,
  VerticalClipLayout,
  VerticalClipSupported,
} from '../src/app/clipvertical';

const SOURCES: [number, number][] = [
  [1280, 720],
  [1920, 1080],
  [768, 432],
  [1266, 585], // phone in landscape (19.5:9)
  [1280, 534], // ultra wide
  [640, 360],
  [590, 1280], // portrait
  [720, 720],
  [0, 0],
];

describe('vertical clip layout', () => {
  it('shows the middle of a 720p clip at 4:3, full width, without the overlay strips', () => {
    const l = VerticalClipLayout(1280, 720);
    expect(l.width).toBe(VERTICAL_WIDTH);
    expect(l.height).toBe(VERTICAL_HEIGHT);
    expect(l.crop).toEqual({ x: 280, y: 90, w: 720, h: 540 });
    expect(l.video).toEqual({ x: 0, y: 371, w: 720, h: 540 });
    // the landscape overlay: scoreline + wordmark down to 86/720, scorer caption from 630/720
    expect(l.crop.y).toBeGreaterThanOrEqual(86);
    expect(l.crop.y + l.crop.h).toBeLessThanOrEqual(630);
  });

  it('keeps the crop inside the source, centred, and the picture undistorted', () => {
    for (const [w, h] of SOURCES) {
      const l = VerticalClipLayout(w, h);
      const sw = Math.max(2, w);
      const sh = Math.max(2, h);
      const { crop, video } = l;
      for (const v of [crop.x, crop.y, crop.w, crop.h, video.x, video.y, video.w, video.h]) expect(Number.isInteger(v)).toBe(true);
      expect(crop.x).toBeGreaterThanOrEqual(0);
      expect(crop.y).toBeGreaterThanOrEqual(0);
      expect(crop.w).toBeGreaterThan(0);
      expect(crop.h).toBeGreaterThan(0);
      expect(crop.x + crop.w).toBeLessThanOrEqual(sw);
      expect(crop.y + crop.h).toBeLessThanOrEqual(sh);
      // centred horizontally, the overlay strips cut off top and bottom alike
      expect(Math.abs(crop.x - (sw - crop.x - crop.w))).toBeLessThanOrEqual(1);
      expect(Math.abs(crop.y - (sh - crop.y - crop.h))).toBeLessThanOrEqual(1);
      expect(crop.w / crop.h).toBeLessThanOrEqual(4 / 3 + 0.01);
      // same aspect on screen (within a pixel)
      expect(Math.abs(video.h - (video.w * crop.h) / crop.w)).toBeLessThanOrEqual(1);
      // inside the frame, centred
      expect(video.x).toBeGreaterThanOrEqual(0);
      expect(video.x + video.w).toBeLessThanOrEqual(l.width);
      expect(Math.abs(video.x - (l.width - video.x - video.w))).toBeLessThanOrEqual(1);
    }
  });

  it('cuts the overlay strips off every landscape clip, and uses the full width', () => {
    for (const [w, h] of SOURCES.filter(([w, h]) => w > h)) {
      const l = VerticalClipLayout(w, h);
      expect(l.crop.y).toBeGreaterThanOrEqual(Math.ceil(h * LANDSCAPE_OVERLAY_STRIP));
      expect(l.video.w).toBe(VERTICAL_WIDTH);
      expect(l.video.x).toBe(0);
    }
  });

  it('stacks the bands: title, scoreline, match, scorer, call to action, wordmark', () => {
    for (const [w, h] of SOURCES) {
      const l = VerticalClipLayout(w, h);
      const order = [l.titleY, l.scorelineY, l.video.y, l.video.y + l.video.h, l.scorerY, l.ctaY, l.hostY, l.wordmarkY, l.height];
      for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
      // room for the scoreline above the match, the scorer below it
      expect(l.video.y - l.scorelineY).toBeGreaterThanOrEqual(60);
      expect(l.ctaY - l.scorerY).toBeGreaterThanOrEqual(60);
      // the match stays in the middle of the frame (clear of the apps' top and bottom controls)
      expect(l.video.y).toBeGreaterThanOrEqual(l.height * 0.2);
      expect(l.video.y + l.video.h).toBeLessThanOrEqual(l.height * 0.8);
    }
  });

  it('scales to other output sizes', () => {
    const l = VerticalClipLayout(1280, 720, 1080, 1920);
    expect(l.video.w).toBe(1080);
    expect(l.video.h).toBe(810);
    expect(l.wordmarkY).toBeLessThan(1920);
  });
});

describe('vertical clip files', () => {
  it('names the file', () => {
    expect(VerticalClipFileName({ extension: 'mp4' })).toBe('football-career-goal-vertical.mp4');
    expect(VerticalClipFileName({ extension: 'webm' })).toBe('football-career-goal-vertical.webm');
  });

  it('is unavailable without MediaRecorder (Node), and says so without throwing', async () => {
    const clip: GoalClip = {
      id: 1,
      blob: new Blob([new Uint8Array(8)], { type: 'video/mp4' }),
      mimeType: 'video/mp4',
      extension: 'mp4',
      duration_ms: 8000,
      width: 1280,
      height: 720,
      info: { homeName: 'NOR', awayName: 'SOU', homeGoals: 1, awayGoals: 0, homeColor: 'red', awayColor: 'blue', goalTeamID: 0 },
      thumbnail: null,
      audio: true,
    };
    expect(VerticalClipSupported(clip)).toBe(false);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(MakeVerticalClip(clip)).rejects.toThrow();
    warn.mockRestore();
    expect(CachedVerticalClip(clip)).toBeNull();
    // a cancelled job rejects with an AbortError
    const controller = new AbortController();
    controller.abort();
    const err = await MakeVerticalClip(clip, { signal: controller.signal }).catch((e: unknown) => e);
    expect(IsAbortError(err)).toBe(true);
  });
});
