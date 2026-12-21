// NEW (not in the original game): vertical (9:16) goal clips for TikTok, Reels and Shorts, made on
// demand from a recorded landscape clip (src/app/clips.ts), so the match pays nothing for them.
// The landscape clip plays in a hidden <video> and is re-recorded, in real time, into a 720x1280
// canvas laid out like a gaming clip:
//
//   ┌──────────────┐  top band: a big "GOAL!" (pops at the goal moment) and the scoreline with
//   │    GOAL!     │  crests and team colours (the landscape overlay's scorebug, scaled up)
//   │ RAV 1–0 NMR  │
//   │┌────────────┐│  the match: the middle of the frame (its overlay strips and the far sides
//   ││   match    ││  cut off, 4:3) at full width, over a blurred, darkened copy of itself
//   │└────────────┘│
//   │ 77' C.Palmer │  bottom band: minute and scorer, "Play free in your browser" + the game's
//   │  play free…  │  host, and the wordmark
//   │   FOOTBALL   │
//   └──────────────┘  the landscape end card is replaced by a vertical one
//
// The sound comes from the video element through a MediaElementAudioSourceNode into a
// MediaStreamAudioDestinationNode (silent on the speakers), on a short-lived AudioContext. Results
// are cached per clip. Without MediaRecorder / captureStream / video playback of the clip there is
// no vertical version; without sound it is made video only.

import { track } from '../ui/analytics';
import {
  ACCENT,
  ACCENT_INK,
  CLIP_AUDIO_BITRATE,
  CLIP_FPS,
  ClipBitrate,
  ClipContainerType,
  ClipExtension,
  ClipFileName,
  ClipHost,
  ClipOverlay,
  ClipScoreline,
  FONT_DIGITS,
  FONT_DISPLAY,
  FONT_TEXT,
  GOLD,
  MakeCanvas,
  OUTRO_FADE_MS,
  OUTRO_MS,
  PickClipFormat,
  RoundRect,
  SpacedText,
  type GoalClip,
  type GoalClipInfo,
} from './clips';

export const VERTICAL_WIDTH = 720;
export const VERTICAL_HEIGHT = 1280;

/**
 * Height of the landscape clip's overlay strips, as a fraction of the frame's short side: the
 * scoreline and wordmark at the top (down to 86/720), the scorer caption at the bottom (from
 * 630/720). The vertical layout cuts them off and draws its own, bigger ones.
 */
export const LANDSCAPE_OVERLAY_STRIP = 0.125;
/** the part of the landscape frame shown: 4:3 around the centre (the replay camera keeps the ball there) */
export const VERTICAL_CROP_ASPECT = 4 / 3;

// ----- layout (pure, unit tested)

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VerticalLayout {
  width: number;
  height: number;
  /** the part of the landscape frame that is shown */
  crop: Rect;
  /** where it is drawn */
  video: Rect;
  /** vertical centres of the bands' elements */
  titleY: number;
  scorelineY: number;
  scorerY: number;
  ctaY: number;
  hostY: number;
  wordmarkY: number;
}

/** the vertical clip's layout for a landscape clip of srcWidth x srcHeight */
export function VerticalClipLayout(srcWidth: number, srcHeight: number, width = VERTICAL_WIDTH, height = VERTICAL_HEIGHT, aspect = VERTICAL_CROP_ASPECT): VerticalLayout {
  const sw = Math.max(2, Math.floor(srcWidth) || 2);
  const sh = Math.max(2, Math.floor(srcHeight) || 2);
  // cut the overlay strips off the top and bottom, then the sides down to `aspect`
  const strip = Math.min(Math.floor(sh / 4), Math.ceil(Math.min(sw, sh) * LANDSCAPE_OVERLAY_STRIP));
  const cropH = sh - 2 * strip;
  const cropW = Math.min(sw, Math.round(cropH * aspect));
  const crop: Rect = { x: Math.floor((sw - cropW) / 2), y: strip, w: cropW, h: cropH };
  // full width; narrower sources (portrait) are limited in height and centred
  const maxVideoH = Math.round(height * 0.44);
  let vw = width;
  let vh = Math.round((width * cropH) / cropW);
  if (vh > maxVideoH) {
    vh = maxVideoH;
    vw = Math.min(width, Math.round((vh * cropW) / cropH));
  }
  const video: Rect = { x: Math.round((width - vw) / 2), y: Math.round(height * 0.29), w: vw, h: vh };
  const below = video.y + video.h;
  return {
    width,
    height,
    crop,
    video,
    titleY: Math.round(height * 0.13),
    scorelineY: Math.round(height * 0.225),
    scorerY: below + Math.round(height * 0.06),
    ctaY: Math.max(below + Math.round(height * 0.125), Math.round(height * 0.845)),
    hostY: Math.max(below + Math.round(height * 0.156), Math.round(height * 0.876)),
    wordmarkY: Math.round(height * 0.94),
  };
}

/** "football-career-goal-vertical.mp4" */
export function VerticalClipFileName(clip: Pick<VerticalClip, 'extension'>): string {
  return ClipFileName(clip, true);
}

// ----- support and cache

export interface VerticalClip {
  blob: Blob;
  /** container type without codecs */
  mimeType: string;
  extension: 'mp4' | 'webm';
  width: number;
  height: number;
  duration_ms: number;
  audio: boolean;
}

export interface MakeVerticalOptions {
  /** 0 .. 1, while the clip is made (about its length in real time) */
  onProgress?: (fraction: number) => void;
  /** aborting cancels (the promise rejects with an AbortError) */
  signal?: AbortSignal;
}

const cache = new WeakMap<GoalClip, VerticalClip>();
const jobs = new WeakMap<GoalClip, Promise<VerticalClip>>();

/** the vertical version made earlier (null: not made yet) */
export function CachedVerticalClip(clip: GoalClip): VerticalClip | null {
  return cache.get(clip) ?? null;
}

/** this browser can make a vertical version of the clip */
export function VerticalClipSupported(clip: GoalClip): boolean {
  try {
    if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return false;
    if (typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return false;
    if (!PickClipFormat((t) => MediaRecorder.isTypeSupported(t), false)) return false;
    return document.createElement('video').canPlayType(clip.mimeType) !== '';
  } catch {
    return false;
  }
}

function AbortError(): Error {
  try {
    return new DOMException('The vertical clip was cancelled', 'AbortError');
  } catch {
    const e = new Error('The vertical clip was cancelled');
    e.name = 'AbortError';
    return e;
  }
}

export function IsAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: string }).name === 'AbortError';
}

/**
 * Makes (or returns the cached) vertical version of a clip. Takes about the clip's length; call it
 * from the user's tap (the sound needs a running AudioContext, created right away).
 */
export function MakeVerticalClip(clip: GoalClip, o: MakeVerticalOptions = {}): Promise<VerticalClip> {
  const cached = cache.get(clip);
  if (cached) {
    o.onProgress?.(1);
    return Promise.resolve(cached);
  }
  // one job per clip at a time (a second caller gets no progress, only the result)
  const running = jobs.get(clip);
  if (running) return running;
  const job = new VerticalJob(clip, o).Run();
  jobs.set(clip, job);
  const forget = () => jobs.delete(clip);
  job.then((vertical) => {
    cache.set(clip, vertical);
    forget();
  }, forget);
  return job;
}

// ----- drawing

/** waits for a promise, at most `ms` */
function Within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms))]);
}

/** the fonts the overlay uses (usually loaded by the menus already) */
async function LoadFonts(): Promise<void> {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
  if (!fonts || typeof fonts.load !== 'function') return;
  await Within(Promise.all(["900 100px 'Alegreya Sans SC'", "800 40px 'Alegreya Sans SC'", "800 40px 'Alegreya Sans'"].map((f) => fonts.load(f).catch(() => []))), 1500);
}

/** the team crests, once decoded (null: none or failed) */
async function LoadLogos(info: GoalClipInfo): Promise<(HTMLImageElement | null)[]> {
  return Promise.all(
    [info.homeLogo, info.awayLogo].map(async (url) => {
      if (!url || typeof Image === 'undefined') return null;
      const img = new Image();
      img.decoding = 'async';
      const loaded = new Promise<boolean>((resolve) => {
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
      });
      img.src = url;
      return (await Within(loaded, 1500)) ? img : null;
    }),
  );
}

/** fits a sprite into maxWidth (scale <= 1) */
function FitScale(width: number, maxWidth: number): number {
  return width > maxWidth ? maxWidth / width : 1;
}

function EaseOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/** draws the vertical frames: static bands pre-rendered once, the match and the title per frame */
class VerticalRenderer {
  readonly canvas: HTMLCanvasElement;
  protected ctx: CanvasRenderingContext2D;
  protected overlay: ClipOverlay;
  /** bands, scoreline, scorer, call to action and wordmark (transparent, full size) */
  protected chrome: HTMLCanvasElement;
  protected title: HTMLCanvasElement;
  /** tiny copy of the frame, scaled up for the blurred backdrop */
  protected blur: HTMLCanvasElement;
  protected blurCtx: CanvasRenderingContext2D;
  protected endCard: HTMLCanvasElement | null = null;
  protected endLineY = 0;
  protected still: HTMLCanvasElement | null = null;
  protected readonly w: number;
  protected readonly h: number;

  constructor(
    protected layout: VerticalLayout,
    protected info: GoalClipInfo,
    logos: (HTMLImageElement | null)[],
    /** when the goal and the end card are on screen (ms of the landscape clip) */
    protected goal_ms: number,
    protected outro_ms: number,
  ) {
    this.w = layout.width;
    this.h = layout.height;
    this.canvas = MakeCanvas(this.w, this.h);
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('no 2D context');
    ctx.imageSmoothingQuality = 'high';
    this.ctx = ctx;
    // the landscape overlay's sprites, at a bigger unit (the frame size only matters for its end card)
    this.overlay = new ClipOverlay(this.w, this.h, info, logos, 1.75);
    this.blur = MakeCanvas(18, 32);
    this.blurCtx = this.blur.getContext('2d')!;
    this.title = this.BuildTitle();
    this.chrome = this.BuildChrome();
  }

  /** draws the frame for clip time t_ms (video: the landscape clip at that time) */
  Draw(video: HTMLVideoElement, t_ms: number): void {
    if (t_ms >= this.outro_ms) {
      this.DrawOutro(t_ms - this.outro_ms);
      return;
    }
    const ctx = this.ctx;
    const { crop, video: v } = this.layout;
    // backdrop: the middle of the frame, 9:16, scaled down to a few pixels and back up (a cheap blur)
    const bw = Math.min(crop.w, Math.round((crop.h * 9) / 16));
    this.blurCtx.drawImage(video, crop.x + (crop.w - bw) / 2, crop.y, bw, crop.h, 0, 0, this.blur.width, this.blur.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.blur, 0, 0, this.w, this.h);
    ctx.fillStyle = 'rgba(5, 10, 8, 0.66)';
    ctx.fillRect(0, 0, this.w, this.h);
    // the match
    ctx.drawImage(video, crop.x, crop.y, crop.w, crop.h, v.x, v.y, v.w, v.h);
    ctx.drawImage(this.chrome, 0, 0);
    this.DrawTitle(t_ms);
  }

  /** the end card over the last frame (fades in, then holds; t_ms from its start) */
  protected DrawOutro(t_ms: number): void {
    const ctx = this.ctx;
    if (!this.still) {
      this.still = MakeCanvas(this.w, this.h);
      this.still.getContext('2d')!.drawImage(this.canvas, 0, 0);
      this.endCard = this.BuildEndCard();
    }
    const a = Math.min(1, t_ms / OUTRO_FADE_MS);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.still, 0, 0);
    ctx.fillStyle = `rgba(6, 12, 9, ${0.86 * a})`;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.globalAlpha = a;
    if (this.endCard) ctx.drawImage(this.endCard, 0, 0);
    // a growing accent line keeps every outro frame different (the stream only sends changes)
    const line = Math.min(1, t_ms / OUTRO_MS) * 300;
    ctx.fillStyle = ACCENT;
    ctx.fillRect((this.w - line) / 2, this.endLineY, line, 4);
    ctx.globalAlpha = 1;
  }

  /** "GOAL!" pops at the goal moment */
  protected DrawTitle(t_ms: number): void {
    const ctx = this.ctx;
    const since = t_ms - this.goal_ms;
    let scale = 1;
    let glow = 0;
    if (since >= 0 && since < 420) {
      const t = since / 420;
      scale = 1.32 - 0.32 * EaseOutBack(t);
      glow = 1 - t;
    }
    const tw = this.title.width * scale;
    const th = this.title.height * scale;
    const x = (this.w - tw) / 2;
    const y = this.layout.titleY - th / 2;
    if (glow > 0) {
      ctx.save();
      ctx.globalAlpha = glow * 0.55;
      const r = Math.max(tw, th) * 0.7;
      const g = ctx.createRadialGradient(this.w / 2, this.layout.titleY, 0, this.w / 2, this.layout.titleY, r);
      g.addColorStop(0, this.info.ownGoal ? GOLD : ACCENT);
      g.addColorStop(1, 'rgba(61, 220, 132, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(this.w / 2 - r, this.layout.titleY - r, r * 2, r * 2);
      ctx.restore();
    }
    ctx.drawImage(this.title, x, y, tw, th);
  }

  protected BuildTitle(): HTMLCanvasElement {
    const text = this.info.ownGoal ? 'OWN GOAL!' : 'GOAL!';
    const maxW = this.w - 80;
    let size = 150;
    const measure = MakeCanvas(1, 1).getContext('2d')!;
    let textW = 0;
    for (; size > 40; size -= 6) {
      measure.font = `900 ${size}px ${FONT_DISPLAY}`;
      textW = SpacedText(measure, text, 0, 0, size * 0.04, false);
      if (textW <= maxW) break;
    }
    const pad = 30;
    const c = MakeCanvas(textW + pad * 2, size * 1.15 + pad * 2);
    const ctx = c.getContext('2d')!;
    ctx.font = `900 ${size}px ${FONT_DISPLAY}`;
    ctx.textBaseline = 'middle';
    const y = c.height / 2 + size * 0.04;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 6;
    const fill = ctx.createLinearGradient(0, pad, 0, c.height - pad);
    if (this.info.ownGoal) {
      fill.addColorStop(0, '#ffe3a3');
      fill.addColorStop(1, GOLD);
    } else {
      fill.addColorStop(0, '#7dffb5');
      fill.addColorStop(1, ACCENT);
    }
    ctx.fillStyle = fill;
    SpacedText(ctx, text, pad, y, size * 0.04);
    return c;
  }

  /** the static parts of the bands (drawn once) */
  protected BuildChrome(): HTMLCanvasElement {
    const { layout, info } = this;
    const w = this.w;
    const c = MakeCanvas(w, this.h);
    const ctx = c.getContext('2d')!;
    const v = layout.video;
    // darker bands above and below the match, so the texts read over any pitch
    const top = ctx.createLinearGradient(0, 0, 0, v.y);
    top.addColorStop(0, 'rgba(4, 8, 6, 0.75)');
    top.addColorStop(1, 'rgba(4, 8, 6, 0.25)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, w, v.y);
    const bottom = ctx.createLinearGradient(0, v.y + v.h, 0, this.h);
    bottom.addColorStop(0, 'rgba(4, 8, 6, 0.25)');
    bottom.addColorStop(1, 'rgba(4, 8, 6, 0.8)');
    ctx.fillStyle = bottom;
    ctx.fillRect(0, v.y + v.h, w, this.h - v.y - v.h);
    // team colours along the edges of the match (home left, away right), accent in the middle
    const edge = 5;
    for (const y of [v.y - edge, v.y + v.h]) {
      ctx.fillStyle = info.homeColor;
      ctx.fillRect(v.x, y, v.w / 2, edge);
      ctx.fillStyle = info.awayColor;
      ctx.fillRect(v.x + v.w / 2, y, v.w / 2, edge);
      ctx.fillStyle = ACCENT;
      ctx.fillRect(v.x + v.w / 2 - 40, y, 80, edge);
    }
    // the scoreline (the landscape scorebug, scaled up; shrunk to fit long names)
    const bug = this.overlay.scorebug;
    const s = FitScale(bug.canvas.width - bug.pad * 2, w - 60);
    const bw = bug.canvas.width * s;
    const bh = bug.canvas.height * s;
    ctx.drawImage(bug.canvas, (w - bw) / 2, layout.scorelineY - bh / 2, bw, bh);
    // minute and scorer
    const tag = this.BuildScorerTag();
    const ts = FitScale(tag.width - 24, w - 60);
    ctx.drawImage(tag, (w - tag.width * ts) / 2, layout.scorerY - (tag.height * ts) / 2, tag.width * ts, tag.height * ts);
    // call to action and wordmark
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.font = `800 34px ${FONT_TEXT}`;
    ctx.fillStyle = '#eef4ef';
    ctx.fillText('Play free in your browser', w / 2, layout.ctaY);
    const host = ClipHost();
    if (host) {
      ctx.font = `800 30px ${FONT_DISPLAY}`;
      ctx.fillStyle = ACCENT;
      ctx.fillText(host, w / 2, layout.hostY);
    }
    ctx.shadowColor = 'transparent';
    const mark = this.overlay.BuildWordmark(1.0, 'center').canvas;
    ctx.drawImage(mark, (w - mark.width) / 2, layout.wordmarkY - mark.height / 2);
    return c;
  }

  /** "[77'] C. Palmer" in the lower-third style, with the scoring team's colour */
  protected BuildScorerTag(): HTMLCanvasElement {
    const info = this.info;
    const h = 78;
    const pad = 22;
    const shadow = 12;
    const minute = info.minute !== undefined ? `${Math.max(1, Math.round(info.minute))}'` : 'GOAL';
    const name = (info.scorer ?? (info.goalTeamID === 0 ? info.homeName : info.awayName)) + (info.ownGoal && info.scorer ? ' (OG)' : '');
    const boxFont = info.minute !== undefined ? `800 40px ${FONT_DIGITS}` : `900 36px ${FONT_DISPLAY}`;
    const nameFont = `800 44px ${FONT_TEXT}`;
    const measure = MakeCanvas(1, 1).getContext('2d')!;
    measure.font = boxFont;
    const boxW = measure.measureText(minute).width + pad * 2;
    measure.font = nameFont;
    const nameW = measure.measureText(name).width;
    const tw = boxW + pad + nameW + pad + 8;
    const c = MakeCanvas(tw + shadow * 2, h + shadow * 2);
    const ctx = c.getContext('2d')!;
    ctx.translate(shadow, shadow);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = shadow;
    ctx.shadowOffsetY = 4;
    RoundRect(ctx, 0, 0, tw, h, 12);
    ctx.fillStyle = 'rgba(8, 14, 11, 0.94)';
    ctx.fill();
    ctx.restore();
    ctx.save();
    RoundRect(ctx, 0, 0, tw, h, 12);
    ctx.clip();
    const box = ctx.createLinearGradient(0, 0, 0, h);
    box.addColorStop(0, info.ownGoal ? '#ffd27a' : ACCENT);
    box.addColorStop(1, info.ownGoal ? GOLD : '#22b86a');
    ctx.fillStyle = box;
    ctx.fillRect(0, 0, boxW, h);
    ctx.fillStyle = info.goalTeamID === 0 ? info.homeColor : info.awayColor;
    ctx.fillRect(tw - 8, 0, 8, h);
    ctx.restore();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.font = boxFont;
    ctx.fillStyle = ACCENT_INK;
    ctx.fillText(minute, boxW / 2, h / 2 + 2);
    ctx.textAlign = 'left';
    ctx.font = nameFont;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name, boxW + pad, h / 2 + 2);
    return c;
  }

  /** the vertical end card (transparent; drawn over the darkened last frame) */
  protected BuildEndCard(): HTMLCanvasElement {
    const w = this.w;
    const h = this.h;
    const c = MakeCanvas(w, h);
    const ctx = c.getContext('2d')!;
    const mark = this.overlay.BuildWordmark(1.55, 'center').canvas;
    const cy = h * 0.45;
    ctx.drawImage(mark, (w - mark.width) / 2, cy - mark.height / 2);
    const below = cy + mark.height / 2;
    this.endLineY = below + 8;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `800 40px ${FONT_TEXT}`;
    ctx.fillStyle = '#eef4ef';
    ctx.fillText('Play free in your browser', w / 2, below + 40);
    const host = ClipHost();
    if (host) {
      ctx.font = `800 34px ${FONT_DISPLAY}`;
      ctx.fillStyle = ACCENT;
      ctx.fillText(host, w / 2, below + 94);
    }
    ctx.font = `800 34px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#9fb3a7';
    ctx.textBaseline = 'bottom';
    ctx.fillText(ClipScoreline(this.info).toUpperCase(), w / 2, cy - mark.height / 2 - 12);
    return c;
  }
}

// ----- making the clip

type AudioContextCtor = typeof AudioContext;

function NewAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor: AudioContextCtor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

/** one vertical clip being made */
class VerticalJob {
  protected audio: AudioContext | null;
  protected video: HTMLVideoElement | null = null;
  protected url: string | null = null;
  protected canvas: HTMLCanvasElement | null = null;
  protected stream: MediaStream | null = null;
  protected recorder: MediaRecorder | null = null;
  protected chunks: Blob[] = [];
  /** the recording has the sound track */
  protected recordsAudio = false;
  protected raf = 0;
  protected cleanups: (() => void)[] = [];
  protected aborted = false;
  protected fail: (e: unknown) => void = () => undefined;

  constructor(
    protected clip: GoalClip,
    protected o: MakeVerticalOptions,
  ) {
    if (o.signal?.aborted || !VerticalClipSupported(clip)) {
      this.audio = null;
      return;
    }
    // the AudioContext and the video are set up right away, inside the user's tap: a context
    // created there runs, and a video once played there may play with sound later (iOS Safari)
    this.audio = clip.audio ? NewAudioContext() : null;
    if (this.audio && this.audio.state === 'suspended') void this.audio.resume().catch(() => undefined);
    const video = document.createElement('video');
    this.video = video;
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1;';
    video.playsInline = true;
    video.preload = 'auto';
    video.muted = !this.audio;
    this.url = URL.createObjectURL(clip.blob);
    video.src = this.url;
    document.body.appendChild(video);
    if (this.audio) {
      try {
        void video.play()?.catch(() => undefined);
        video.pause();
      } catch {
        // played for real later
      }
    }
  }

  async Run(): Promise<VerticalClip> {
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const signal = this.o.signal;
      if (signal?.aborted) throw AbortError();
      if (!VerticalClipSupported(this.clip)) throw new Error('vertical clips are not supported here');
      const onAbort = () => {
        this.aborted = true;
        this.fail(AbortError());
      };
      signal?.addEventListener('abort', onAbort);
      this.cleanups.push(() => signal?.removeEventListener('abort', onAbort));
      const result = await this.Make();
      track('clip_vertical', { format: result.extension, seconds: Math.round(result.duration_ms / 1000), kb: Math.round(result.blob.size / 1024), audio: result.audio, wait_s: Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started) / 1000) });
      return result;
    } catch (e) {
      if (!IsAbortError(e)) {
        console.warn('vertical clip failed', e);
        track('clip_vertical_failed', {});
      }
      throw e;
    } finally {
      this.Cleanup();
    }
  }

  /** rejects as soon as the job fails or is cancelled */
  protected Guard<T>(promise: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const prev = this.fail;
      this.fail = (e) => {
        prev(e);
        reject(e);
      };
      if (this.aborted) reject(AbortError());
      promise.then(resolve, reject);
    });
  }

  protected async Make(): Promise<VerticalClip> {
    const clip = this.clip;
    const [, logos] = await this.Guard(Promise.all([LoadFonts(), LoadLogos(clip.info)]));

    // the landscape clip, out of sight (created with the job)
    const video = this.video;
    if (!video) throw new Error('vertical clips are not supported here');
    if (video.currentTime > 0) video.currentTime = 0;
    await this.Guard(
      new Promise<void>((resolve, reject) => {
        if (video.error) reject(new Error('the clip cannot be played here'));
        else if (video.readyState >= 2) resolve();
        video.addEventListener('loadeddata', () => resolve(), { once: true });
        video.addEventListener('error', () => reject(new Error('the clip cannot be played here')), { once: true });
        const timer = setTimeout(() => reject(new Error('the clip took too long to load')), 10000);
        this.cleanups.push(() => clearTimeout(timer));
      }),
    );

    const layout = VerticalClipLayout(video.videoWidth || clip.width, video.videoHeight || clip.height);
    const outro_ms = clip.outro_ms ?? Math.max(0, clip.duration_ms - OUTRO_MS);
    const goal_ms = clip.goal_ms ?? Math.max(0, outro_ms - 3200);
    const renderer = new VerticalRenderer(layout, clip.info, logos, goal_ms, outro_ms);
    const canvas = renderer.canvas;
    this.canvas = canvas;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;left:-10000px;top:0;width:4px;height:4px;opacity:0;pointer-events:none;';
    document.body.appendChild(canvas);
    renderer.Draw(video, 0);

    // the sound: the video element into the recording only (never the speakers)
    let audioTrack: MediaStreamTrack | null = null;
    const ctx = this.audio;
    if (ctx) {
      if (ctx.state !== 'running') await this.Guard(Within(ctx.resume().catch(() => undefined), 1000));
      if (ctx.state === 'running') {
        try {
          const element = ctx.createMediaElementSource(video);
          const dest = ctx.createMediaStreamDestination();
          element.connect(dest);
          audioTrack = dest.stream.getAudioTracks()[0] ?? null;
        } catch (e) {
          console.warn('vertical clip: no sound', e);
          audioTrack = null;
        }
      }
      if (!audioTrack) video.muted = true;
    }

    // play first (a refused unmuted play falls back to a silent clip), then record both tracks
    try {
      await this.Guard(video.play());
    } catch (e) {
      if (IsAbortError(e) || video.muted) throw e;
      audioTrack?.stop();
      audioTrack = null;
      video.muted = true;
      await this.Guard(video.play());
    }

    const recorder = this.StartRecorder(canvas, audioTrack, layout);
    const recordStart = performance.now();
    let paused_ms = 0;

    const total_ms = Math.max(1000, clip.duration_ms);
    let lastDraw = -Infinity;
    let lastTime = -1;
    let lastAdvance = performance.now();
    let pausedAt = 0;
    const done = new Promise<void>((resolve, reject) => {
      const frame = () => {
        this.raf = requestAnimationFrame(frame);
        const now = performance.now();
        if (document.hidden) return;
        const t = video.currentTime;
        if (t !== lastTime) {
          lastTime = t;
          lastAdvance = now;
        } else if (now - lastAdvance > 8000 && !video.paused) {
          reject(new Error('the clip stopped playing'));
          return;
        }
        // at most the recording frame rate
        if (now - lastDraw < 1000 / CLIP_FPS - 4) return;
        lastDraw = now;
        try {
          renderer.Draw(video, t * 1000);
        } catch (e) {
          reject(e);
          return;
        }
        this.o.onProgress?.(Math.min(0.99, (t * 1000) / total_ms));
      };
      this.raf = requestAnimationFrame(frame);
      video.addEventListener(
        'ended',
        () => {
          // the last frame, then a moment for the encoder
          try {
            renderer.Draw(video, video.currentTime * 1000);
          } catch {
            // the previous frame stays
          }
          setTimeout(resolve, 150);
        },
        { once: true },
      );
      video.addEventListener('error', () => reject(new Error('the clip stopped playing')), { once: true });
      // a hidden tab stops drawing: pause both, carry on when it is back
      const onVisibility = () => {
        if (document.hidden) {
          video.pause();
          if (recorder.state === 'recording') recorder.pause();
          pausedAt = performance.now();
        } else {
          if (recorder.state === 'paused') recorder.resume();
          if (pausedAt) paused_ms += performance.now() - pausedAt;
          pausedAt = 0;
          lastAdvance = performance.now();
          void video.play().catch(() => undefined);
        }
      };
      document.addEventListener('visibilitychange', onVisibility);
      this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
    });
    await this.Guard(done);
    cancelAnimationFrame(this.raf);
    this.raf = 0;

    const stopped = new Promise<void>((resolve) => {
      recorder.addEventListener('stop', () => resolve(), { once: true });
    });
    recorder.stop();
    await this.Guard(Within(stopped, 5000));
    const duration_ms = Math.round(performance.now() - recordStart - paused_ms);
    const type = ClipContainerType(recorder.mimeType || '');
    const blob = new Blob(this.chunks, { type });
    if (blob.size === 0) throw new Error('the vertical clip is empty');
    this.o.onProgress?.(1);
    return { blob, mimeType: type, extension: ClipExtension(type), width: layout.width, height: layout.height, duration_ms, audio: this.recordsAudio };
  }

  protected StartRecorder(canvas: HTMLCanvasElement, audioTrack: MediaStreamTrack | null, layout: VerticalLayout): MediaRecorder {
    const stream = canvas.captureStream(CLIP_FPS);
    this.stream = stream;
    const videoBitsPerSecond = ClipBitrate(layout.width, layout.height, CLIP_FPS);
    const attempt = (withAudio: boolean): MediaRecorder => {
      const format = PickClipFormat((t) => MediaRecorder.isTypeSupported(t), withAudio);
      if (!format) throw new Error('this browser cannot record clips');
      const tracks = format.audio && audioTrack ? [...stream.getVideoTracks(), audioTrack] : stream.getVideoTracks();
      const recorder = new MediaRecorder(new MediaStream(tracks), format.audio ? { mimeType: format.mimeType, videoBitsPerSecond, audioBitsPerSecond: CLIP_AUDIO_BITRATE } : { mimeType: format.mimeType, videoBitsPerSecond });
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };
      recorder.onerror = (e) => {
        console.warn('vertical clip: recorder error', e);
        this.fail(new Error('the recorder failed'));
      };
      recorder.start();
      this.recordsAudio = format.audio && audioTrack !== null;
      return recorder;
    };
    let recorder: MediaRecorder;
    if (audioTrack) {
      try {
        recorder = attempt(true);
      } catch (e) {
        console.warn('vertical clip: recording with sound failed, video only', e);
        audioTrack.stop();
        recorder = attempt(false);
      }
    } else {
      recorder = attempt(false);
    }
    this.recorder = recorder;
    return recorder;
  }

  protected Cleanup(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const c of this.cleanups.splice(0)) {
      try {
        c();
      } catch {
        // cleaning up
      }
    }
    try {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.recorder.ondataavailable = null;
        this.recorder.stop();
      }
    } catch {
      // already stopped
    }
    this.recorder = null;
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.stream = null;
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute('src');
      try {
        this.video.load();
      } catch {
        // detached
      }
      this.video.remove();
      this.video = null;
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.canvas?.remove();
    this.canvas = null;
    this.chunks = [];
    if (this.audio) {
      void this.audio.close().catch(() => undefined);
      this.audio = null;
    }
  }
}
