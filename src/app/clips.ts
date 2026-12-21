// NEW (not in the original game): shareable goal clips. While a goal replay plays, every rendered
// frame of the WebGL canvas is copied onto a 2D canvas (max 1280x720) together with a small
// broadcast overlay (scoreline, scorer, wordmark), and that canvas is recorded with
// canvas.captureStream() + MediaRecorder (MP4/H.264 where the browser can, else WebM). A short end
// card is appended after the replay. The finished clips of the current match live in a small
// in-memory store (max MAX_CLIPS) that the result / report screens read.
//
// Sound: when the match has audio (src/app/addons/clipaudio.ts), the game's master output is
// tapped into the recording too (src/app/clipsound.ts: crowd, reactions, ball, whistles, with a
// roar at the goal moment), in a format with an audio codec (AAC or Opus); without audio, or when
// the browser cannot record sound, the clip is video only. The recorder starts once both tracks
// exist, so picture and sound start together.
//
// Cost: nothing outside replays (ClipFrameRendered() is a null check); while recording, one
// drawImage of the frame plus a few small overlay sprites per rendered frame. Browsers without
// MediaRecorder / captureStream simply produce no clips.

import { track } from '../ui/analytics';
import { ClipSound, GetClipAudioSource } from './clipsound';

// ----- clip data

export interface GoalClipInfo {
  /** short team names, e.g. "RAV" */
  homeName: string;
  awayName: string;
  homeGoals: number;
  awayGoals: number;
  /** css colours of the teams (scoreboard stripes) */
  homeColor: string;
  awayColor: string;
  /** the team the goal counts for (0 home, 1 away) */
  goalTeamID: 0 | 1;
  /** team crest image URLs (optional) */
  homeLogo?: string;
  awayLogo?: string;
  /** "J. Smith" (omitted when unknown) */
  scorer?: string;
  /** match minute (omitted when unknown) */
  minute?: number;
  ownGoal?: boolean;
}

export interface GoalClip {
  id: number;
  blob: Blob;
  /** container type without codecs, e.g. "video/mp4" */
  mimeType: string;
  extension: 'mp4' | 'webm';
  duration_ms: number;
  width: number;
  height: number;
  info: GoalClipInfo;
  /** small JPEG data URL (null if the canvas could not be read) */
  thumbnail: string | null;
  /** the clip has a sound track */
  audio: boolean;
  /** NEW: when the goal moment is on screen (ms from the start of the video; unknown: omitted) */
  goal_ms?: number;
  /** NEW: when the end card starts (ms from the start of the video; unknown: omitted) */
  outro_ms?: number;
}

// ----- pure helpers (unit tested)

/** preferred recording formats, best first: MP4/H.264 shares and plays everywhere (phones too) */
export const CLIP_MIME_CANDIDATES: readonly string[] = [
  'video/mp4;codecs=avc1',
  'video/mp4;codecs=h264',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

/**
 * formats with sound, best first: MP4 with AAC (plays and shares everywhere), MP4 with Opus
 * (Chromium builds without an AAC encoder), plain MP4 (Safari records H.264 + AAC), then WebM with
 * Opus (Firefox). A plain container records whatever tracks the stream has.
 */
export const CLIP_AV_MIME_CANDIDATES: readonly string[] = [
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=avc1,opus',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export interface ClipFormat {
  mimeType: string;
  /** the format records the audio track too */
  audio: boolean;
}

/**
 * The recording format: with sound when wanted and possible, else video only (null: the browser
 * cannot record at all).
 */
export function PickClipFormat(isTypeSupported: (type: string) => boolean, withAudio: boolean): ClipFormat | null {
  if (withAudio) {
    const av = PickClipMimeType(isTypeSupported, CLIP_AV_MIME_CANDIDATES);
    if (av) return { mimeType: av, audio: true };
  }
  const video = PickClipMimeType(isTypeSupported);
  return video ? { mimeType: video, audio: false } : null;
}

/** the first candidate the browser can record (null: none) */
export function PickClipMimeType(isTypeSupported: (type: string) => boolean, candidates: readonly string[] = CLIP_MIME_CANDIDATES): string | null {
  for (const type of candidates) {
    try {
      if (isTypeSupported(type)) return type;
    } catch {
      // some implementations throw on unknown types
    }
  }
  return null;
}

/** "video/mp4;codecs=avc1" -> "video/mp4" */
export function ClipContainerType(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  return base || 'video/webm';
}

export function ClipExtension(mime: string): 'mp4' | 'webm' {
  const base = ClipContainerType(mime);
  return base === 'video/mp4' || base === 'video/quicktime' ? 'mp4' : 'webm';
}

/**
 * Output size for a source canvas: same aspect ratio, never upscaled, fitted into 1280x720
 * (landscape) or 720x1280 (portrait), even dimensions (H.264 needs them).
 */
export function ClipOutputSize(srcWidth: number, srcHeight: number, maxLong = 1280, maxShort = 720): { width: number; height: number } {
  const w = Math.max(2, Math.floor(srcWidth) || 2);
  const h = Math.max(2, Math.floor(srcHeight) || 2);
  const portrait = h > w;
  const maxW = portrait ? maxShort : maxLong;
  const maxH = portrait ? maxLong : maxShort;
  const scale = Math.min(1, maxW / w, maxH / h);
  const even = (x: number) => Math.max(2, Math.floor(x / 2) * 2);
  return { width: even(w * scale), height: even(h * scale) };
}

/** video bitrate for a clip size (~4 Mbit/s at 720p30) */
export function ClipBitrate(width: number, height: number, fps = 30): number {
  return Math.round(Math.min(5_000_000, Math.max(1_500_000, width * height * fps * 0.15)));
}

/** "football-career-goal.mp4", or "football-career-goal-vertical.mp4" for the 9:16 version */
export function ClipFileName(clip: Pick<GoalClip, 'extension'>, vertical = false): string {
  return `football-career-goal${vertical ? '-vertical' : ''}.${clip.extension}`;
}

/** "Smith 23'" / "Own goal 81'" / "Goal" */
export function ClipLabel(info: GoalClipInfo): string {
  const who = info.ownGoal ? `Own goal${info.scorer ? ` (${info.scorer})` : ''}` : (info.scorer ?? 'Goal');
  return info.minute !== undefined ? `${who} ${Math.max(1, Math.round(info.minute))}'` : who;
}

export function ClipScoreline(info: GoalClipInfo): string {
  return `${info.homeName} ${info.homeGoals}–${info.awayGoals} ${info.awayName}`;
}

/** share sheet title */
export function ClipShareTitle(info: GoalClipInfo): string {
  return `Goal! ${ClipScoreline(info)}`;
}

/** share text: score and minute only (no player names: they can be the player's own name) */
export function ClipShareText(info: GoalClipInfo): string {
  const minute = info.minute !== undefined ? ` (${Math.max(1, Math.round(info.minute))}')` : '';
  const what = info.ownGoal ? 'An own goal' : 'What a goal';
  return `${what}! ${ClipScoreline(info)}${minute} ⚽ Scored in Football Career — play it free in your browser:`;
}

/** "0:07" */
export function FormatClipDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ----- clip store (one match at a time)

export const MAX_CLIPS = 5;

let sessionID = 0;
let clips: GoalClip[] = [];
let pending = 0;
let nextClipID = 1;
const listeners = new Set<() => void>();

function Notify(): void {
  for (const l of [...listeners]) {
    try {
      l();
    } catch (e) {
      console.error('goal clip listener failed', e);
    }
  }
}

/** a new match starts: drops the previous match's clips and ignores its unfinished recordings */
export function BeginClipSession(): number {
  sessionID++;
  clips = [];
  pending = 0;
  Notify();
  return sessionID;
}

/** the clips are not needed any more (screen left): frees them */
export function ReleaseGoalClips(): void {
  if (clips.length === 0 && pending === 0) return;
  BeginClipSession();
}

export function GetClipSession(): number {
  return sessionID;
}

/** the current match's clips, oldest first */
export function GetGoalClips(): readonly GoalClip[] {
  return clips;
}

/** recordings of the current match that are still being finished */
export function PendingGoalClips(): number {
  return pending;
}

/** adds a finished clip of `session` (ignored if that match is over); keeps the last MAX_CLIPS */
export function AddGoalClip(clip: Omit<GoalClip, 'id'> & { id?: number }, session = sessionID): GoalClip | null {
  if (session !== sessionID) return null;
  const stored: GoalClip = { ...clip, id: clip.id ?? nextClipID++ };
  clips = [...clips, stored].slice(-MAX_CLIPS);
  Notify();
  return stored;
}

export function SetClipPending(session: number, delta: number): void {
  if (session !== sessionID) return;
  pending = Math.max(0, pending + delta);
  Notify();
}

/** listens for clip list / pending changes; returns the unsubscribe function */
export function OnGoalClipsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ----- recording (browser only)

export const CLIP_FPS = 30;
/** replays skipped before the goal (or right after it) are not kept */
const MIN_REPLAY_MS = 1500;
const MIN_AFTER_GOAL_MS = 600;
/** end card after the replay: fade in, then hold */
export const OUTRO_FADE_MS = 280;
export const OUTRO_MS = 1400;
/** audio bitrate of the clips with sound */
export const CLIP_AUDIO_BITRATE = 128_000;
export const FONT_DISPLAY = "'Alegreya Sans SC', 'Alegreya Sans', 'Segoe UI', system-ui, sans-serif";
export const FONT_TEXT = "'Alegreya Sans', 'Segoe UI', system-ui, sans-serif";
/** lining figures for the score (the Alegreya digits are old-style) */
export const FONT_DIGITS = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, system-ui, sans-serif";
export const ACCENT = '#3ddc84';
export const ACCENT_INK = '#062414';
export const GOLD = '#f2c14e';

let supportedMime: string | null | undefined;
let supportedAVMime: string | null | undefined;

function CanRecordCanvas(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

/** the recording format this browser supports (null: no clips) */
export function SupportedClipMimeType(): string | null {
  if (supportedMime !== undefined) return supportedMime;
  supportedMime = null;
  try {
    if (CanRecordCanvas()) supportedMime = PickClipMimeType((t) => MediaRecorder.isTypeSupported(t));
  } catch {
    supportedMime = null;
  }
  return supportedMime;
}

/** the recording format with sound this browser supports (null: clips are video only) */
export function SupportedClipAVMimeType(): string | null {
  if (supportedAVMime !== undefined) return supportedAVMime;
  supportedAVMime = null;
  try {
    if (CanRecordCanvas() && typeof MediaStream !== 'undefined') {
      const format = PickClipFormat((t) => MediaRecorder.isTypeSupported(t), true);
      supportedAVMime = format?.audio ? format.mimeType : null;
    }
  } catch {
    supportedAVMime = null;
  }
  return supportedAVMime;
}

export function ClipRecordingSupported(): boolean {
  return SupportedClipMimeType() !== null;
}

export function MakeCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(width));
  c.height = Math.max(1, Math.ceil(height));
  return c;
}

export function RoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** letter-spaced text (canvas letterSpacing is not everywhere yet); returns the width */
export function SpacedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, draw = true): number {
  let cx = x;
  for (const ch of text) {
    if (draw) ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
  return cx - x - (text.length > 0 ? spacing : 0);
}

/** the game's public host for the end cards ('' on localhost / file URLs) */
export function ClipHost(): string {
  const host = typeof location !== 'undefined' ? location.host : '';
  return host && !/^(localhost|127\.|\[?::1|0\.0\.0\.0)/.test(host) ? host : '';
}

/** a pre-rendered overlay element; `pad` is the transparent border kept for its drop shadow */
export interface Sprite {
  canvas: HTMLCanvasElement;
  pad: number;
}

/** pre-rendered overlay sprites (drawn once per clip, blitted every frame) */
export class ClipOverlay {
  readonly u: number;
  scorebug: Sprite;
  readonly wordmark: Sprite;
  readonly lowerThird: Sprite;
  /** y of the accent line under the end card's wordmark */
  endLineY = 0;
  protected readonly margin: number;

  constructor(
    protected width: number,
    protected height: number,
    protected info: GoalClipInfo,
    /** team crests (used once loaded) */
    protected logos: (HTMLImageElement | null)[] = [null, null],
    /** size unit (1 = sized for a 720p frame); default from the frame size */
    u?: number,
  ) {
    this.u = u ?? Math.min(width, height) / 720;
    this.margin = Math.round(26 * this.u);
    this.scorebug = this.BuildScorebug();
    this.wordmark = this.BuildWordmark(1);
    this.lowerThird = this.BuildLowerThird();
  }

  /** draws the overlay; goalElapsed_ms < 0 before the goal moment (lower third hidden) */
  Draw(ctx: CanvasRenderingContext2D, goalElapsed_ms: number): void {
    const m = this.margin;
    const bug = this.scorebug;
    ctx.drawImage(bug.canvas, m - bug.pad, m - bug.pad);
    const mark = this.wordmark;
    ctx.drawImage(mark.canvas, this.width - m - mark.canvas.width + mark.pad, m - mark.pad);
    if (goalElapsed_ms >= 0) {
      const t = Math.min(1, goalElapsed_ms / 320);
      const ease = 1 - (1 - t) * (1 - t) * (1 - t);
      const lt = this.lowerThird;
      ctx.globalAlpha = ease;
      ctx.drawImage(lt.canvas, m - lt.pad - (1 - ease) * 40 * this.u, this.height - m - lt.canvas.height + lt.pad);
      ctx.globalAlpha = 1;
    }
  }

  /** rebuilds the scoreline sprite (a crest finished loading) */
  RebuildScorebug(): void {
    this.scorebug = this.BuildScorebug(true);
  }

  BuildScorebug(withLogos = true): Sprite {
    const u = this.u;
    const info = this.info;
    const h = Math.round(44 * u);
    const pad = 12 * u;
    const stripe = 6 * u;
    const logos = withLogos ? this.logos.map((img) => (img && img.complete && img.naturalWidth > 0 ? img : null)) : [null, null];
    const crest = Math.round(h * 0.7);
    const crestW = (i: number) => (logos[i] ? crest + pad * 0.6 : 0);
    const nameFont = `800 ${Math.round(23 * u)}px ${FONT_DISPLAY}`;
    const scoreFont = `800 ${Math.round(25 * u)}px ${FONT_DIGITS}`;
    const measure = MakeCanvas(1, 1).getContext('2d')!;
    measure.font = nameFont;
    const homeW = measure.measureText(info.homeName).width;
    const awayW = measure.measureText(info.awayName).width;
    measure.font = scoreFont;
    const scoreText = `${info.homeGoals} – ${info.awayGoals}`;
    const scoreW = measure.measureText(scoreText).width + pad * 2;
    const w = stripe + pad + crestW(0) + homeW + pad + scoreW + pad + awayW + crestW(1) + pad + stripe;
    const shadow = 10 * u;
    const c = MakeCanvas(w + shadow * 2, h + shadow * 2);
    const ctx = c.getContext('2d')!;
    ctx.translate(shadow, shadow);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = shadow;
    ctx.shadowOffsetY = 3 * u;
    RoundRect(ctx, 0, 0, w, h, 6 * u);
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, 'rgba(16, 24, 20, 0.95)');
    bg.addColorStop(1, 'rgba(6, 10, 8, 0.95)');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();
    ctx.save();
    RoundRect(ctx, 0, 0, w, h, 6 * u);
    ctx.clip();
    ctx.fillStyle = info.homeColor;
    ctx.fillRect(0, 0, stripe, h);
    ctx.fillStyle = info.awayColor;
    ctx.fillRect(w - stripe, 0, stripe, h);
    // score box in the game's accent green (like the in-match scoreboard)
    const scoreX = stripe + pad + crestW(0) + homeW + pad;
    const box = ctx.createLinearGradient(0, 0, 0, h);
    box.addColorStop(0, ACCENT);
    box.addColorStop(1, '#22b86a');
    ctx.fillStyle = box;
    ctx.fillRect(scoreX, 0, scoreW, h);
    ctx.restore();
    const homeX = stripe + pad + crestW(0);
    const awayX = scoreX + scoreW + pad;
    if (logos[0]) ctx.drawImage(logos[0], stripe + pad, (h - crest) / 2, crest, crest);
    if (logos[1]) ctx.drawImage(logos[1], awayX + awayW + pad * 0.6, (h - crest) / 2, crest, crest);
    ctx.textBaseline = 'middle';
    ctx.font = nameFont;
    ctx.fillStyle = '#eef4ef';
    ctx.fillText(info.homeName, homeX, h / 2 + 1 * u);
    ctx.fillText(info.awayName, awayX, h / 2 + 1 * u);
    // the scoring side's name is underlined in the accent colour
    ctx.fillStyle = ACCENT;
    if (info.goalTeamID === 0) ctx.fillRect(homeX, h - 7 * u, homeW, 2.5 * u);
    else ctx.fillRect(awayX, h - 7 * u, awayW, 2.5 * u);
    ctx.font = scoreFont;
    ctx.fillStyle = ACCENT_INK;
    ctx.textAlign = 'center';
    ctx.fillText(scoreText, scoreX + scoreW / 2, h / 2 + 1.5 * u);
    if (withLogos && (logos[0] || logos[1])) {
      // a crest that taints the canvas would break the recording: leave the crests out then
      try {
        ctx.getImageData(0, 0, 1, 1);
      } catch {
        return this.BuildScorebug(false);
      }
    }
    return { canvas: c, pad: shadow };
  }

  /** "FOOTBALL / CAREER" (like the boot splash); scale 1 = corner mark */
  BuildWordmark(scale: number, align: 'right' | 'center' = 'right'): Sprite {
    const u = this.u * scale;
    const topFont = `800 ${Math.round(15 * u)}px ${FONT_DISPLAY}`;
    const mainFont = `900 ${Math.round(34 * u)}px ${FONT_DISPLAY}`;
    const measure = MakeCanvas(1, 1).getContext('2d')!;
    measure.font = topFont;
    const topSpacing = 0.42 * 15 * u;
    const topW = SpacedText(measure, 'FOOTBALL', 0, 0, topSpacing, false);
    measure.font = mainFont;
    const mainSpacing = 0.04 * 34 * u;
    const mainW = SpacedText(measure, 'CAREER', 0, 0, mainSpacing, false);
    const pad = 8 * u;
    const w = Math.max(topW, mainW) + pad * 2;
    const h = 15 * u + 34 * u + pad * 1.5;
    const c = MakeCanvas(w, h);
    const ctx = c.getContext('2d')!;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
    ctx.shadowBlur = 6 * u;
    ctx.shadowOffsetY = 1.5 * u;
    ctx.textBaseline = 'top';
    const x = (textW: number) => (align === 'center' ? (w - textW) / 2 : w - pad - textW);
    ctx.font = topFont;
    ctx.fillStyle = ACCENT;
    SpacedText(ctx, 'FOOTBALL', x(topW), pad * 0.6, topSpacing);
    ctx.font = mainFont;
    ctx.fillStyle = '#ffffff';
    SpacedText(ctx, 'CAREER', x(mainW), pad * 0.6 + 15 * u, mainSpacing);
    return { canvas: c, pad };
  }

  protected BuildLowerThird(): Sprite {
    const u = this.u;
    const info = this.info;
    const h = Math.round(54 * u);
    const tagFont = `900 ${Math.round(26 * u)}px ${FONT_DISPLAY}`;
    const nameFont = `800 ${Math.round(28 * u)}px ${FONT_TEXT}`;
    const minuteFont = `800 ${Math.round(22 * u)}px ${FONT_DISPLAY}`;
    const tag = info.ownGoal ? 'OWN GOAL' : 'GOAL';
    const name = info.scorer ?? (info.goalTeamID === 0 ? info.homeName : info.awayName);
    const minute = info.minute !== undefined ? `${Math.max(1, Math.round(info.minute))}'` : '';
    const measure = MakeCanvas(1, 1).getContext('2d')!;
    const pad = 16 * u;
    measure.font = tagFont;
    const tagSpacing = 0.08 * 26 * u;
    const tagW = SpacedText(measure, tag, 0, 0, tagSpacing, false) + pad * 2;
    measure.font = nameFont;
    const nameW = measure.measureText(name).width;
    measure.font = minuteFont;
    const minuteW = minute ? measure.measureText(minute).width + pad * 0.8 : 0;
    const w = tagW + pad + nameW + minuteW + pad;
    const shadow = 10 * u;
    const c = MakeCanvas(w + shadow * 2, h + shadow * 2);
    const ctx = c.getContext('2d')!;
    ctx.translate(shadow, shadow);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = shadow;
    ctx.shadowOffsetY = 3 * u;
    RoundRect(ctx, 0, 0, w, h, 7 * u);
    ctx.fillStyle = 'rgba(8, 14, 11, 0.92)';
    ctx.fill();
    ctx.restore();
    ctx.save();
    RoundRect(ctx, 0, 0, w, h, 7 * u);
    ctx.clip();
    const tagBg = ctx.createLinearGradient(0, 0, 0, h);
    tagBg.addColorStop(0, info.ownGoal ? '#ffd27a' : ACCENT);
    tagBg.addColorStop(1, info.ownGoal ? GOLD : '#22b86a');
    ctx.fillStyle = tagBg;
    ctx.fillRect(0, 0, tagW, h);
    // team colour edge
    ctx.fillStyle = info.goalTeamID === 0 ? info.homeColor : info.awayColor;
    ctx.fillRect(w - 6 * u, 0, 6 * u, h);
    ctx.restore();
    ctx.textBaseline = 'middle';
    ctx.font = tagFont;
    ctx.fillStyle = ACCENT_INK;
    SpacedText(ctx, tag, pad, h / 2 + 1.5 * u, tagSpacing);
    ctx.font = nameFont;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(name, tagW + pad, h / 2 + 1 * u);
    if (minute) {
      ctx.font = minuteFont;
      ctx.fillStyle = '#9fb3a7';
      ctx.fillText(minute, tagW + pad + nameW + pad * 0.8, h / 2 + 1.5 * u);
    }
    return { canvas: c, pad: shadow };
  }

  /** the end card (full frame, transparent background) */
  BuildEndCard(): HTMLCanvasElement {
    const u = this.u;
    const w = this.width;
    const h = this.height;
    const c = MakeCanvas(w, h);
    const ctx = c.getContext('2d')!;
    const mark = this.BuildWordmark(2.4, 'center').canvas;
    const cy = h * 0.44;
    ctx.drawImage(mark, (w - mark.width) / 2, cy - mark.height / 2);
    const below = cy + mark.height / 2;
    this.endLineY = below + 4 * u;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `800 ${Math.round(26 * u)}px ${FONT_TEXT}`;
    ctx.fillStyle = '#eef4ef';
    ctx.fillText('Play free in your browser', w / 2, below + 22 * u);
    const host = ClipHost();
    if (host) {
      ctx.font = `800 ${Math.round(22 * u)}px ${FONT_DISPLAY}`;
      ctx.fillStyle = ACCENT;
      ctx.fillText(host, w / 2, below + 58 * u);
    }
    // the final score, small, above the wordmark
    ctx.font = `800 ${Math.round(22 * u)}px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#9fb3a7';
    ctx.textBaseline = 'bottom';
    ctx.fillText(ClipScoreline(this.info).toUpperCase(), w / 2, cy - mark.height / 2 - 6 * u);
    return c;
  }
}

type RecorderState = 'waiting' | 'recording' | 'outro' | 'stopping' | 'done';

/** records one goal replay; created by StartGoalClip(), fed by ClipFrameRendered() */
export class GoalClipRecorder {
  /** resolves with the finished clip, or null (too short, unsupported, failed) */
  readonly done: Promise<GoalClip | null>;
  protected resolveDone!: (clip: GoalClip | null) => void;
  protected state: RecorderState = 'waiting';
  protected canvas: HTMLCanvasElement | null = null;
  protected ctx: CanvasRenderingContext2D | null = null;
  protected stream: MediaStream | null = null;
  protected recorder: MediaRecorder | null = null;
  protected chunks: Blob[] = [];
  protected overlay: ClipOverlay | null = null;
  protected firstFrameAt = 0;
  protected replayDuration_ms = 0;
  protected goalAt = -1;
  protected thumbnail: string | null = null;
  protected wantThumbnail = false;
  protected keep = true;
  protected armed = false;
  protected framesSeen = 0;
  protected timer: ReturnType<typeof setTimeout> | null = null;
  protected logos: (HTMLImageElement | null)[];
  /** NEW: the clip's sound (null: video only) */
  protected sound: ClipSound | null = null;
  /** the recording includes the sound track */
  protected withAudio = false;

  constructor(
    readonly info: GoalClipInfo,
    protected mimeType: string,
    /** NEW: format with sound and the clip's sound (both or neither) */
    protected av: { mimeType: string; sound: ClipSound } | null = null,
  ) {
    this.sound = av?.sound ?? null;
    this.done = new Promise((resolve) => (this.resolveDone = resolve));
    // the crests are usually cached (the scoreboard shows them): they join the overlay once decoded
    this.logos = [info.homeLogo, info.awayLogo].map((url) => {
      if (!url || typeof Image === 'undefined') return null;
      const img = new Image();
      img.decoding = 'async';
      img.addEventListener('load', () => this.overlay?.RebuildScorebug(), { once: true });
      img.src = url;
      return img;
    });
  }

  /** frames are recorded from now on (before: the camera is still moving into the replay) */
  Arm(): void {
    this.armed = true;
  }

  /** rendered frames offered so far (the director arms a few steps after the first one) */
  FramesSeen(): number {
    return this.framesSeen;
  }

  /** the goal moment is on screen: shows the scorer caption and grabs the thumbnail */
  MarkGoal(): void {
    if (this.goalAt >= 0) return;
    this.goalAt = performance.now();
    this.wantThumbnail = true;
    // NEW: the crowd roars in the clip
    if (this.state === 'recording' && this.withAudio) this.sound?.MarkGoal();
  }

  /** copies the frame that was just rendered (call right after rendering, same task) */
  Frame(source: HTMLCanvasElement): void {
    this.framesSeen++;
    if (this.state === 'waiting') {
      if (!this.armed || !this.Begin(source)) return;
    }
    if (this.state !== 'recording' || !this.ctx || !this.canvas || !this.overlay) return;
    const ctx = this.ctx;
    const now = performance.now();
    try {
      ctx.drawImage(source, 0, 0, this.canvas.width, this.canvas.height);
      this.overlay.Draw(ctx, this.goalAt >= 0 ? now - this.goalAt : -1);
      if (this.wantThumbnail && now - this.goalAt >= 450) {
        this.wantThumbnail = false;
        this.TakeThumbnail();
      }
    } catch (e) {
      console.warn('goal clip: frame copy failed', e);
      this.Abort();
    }
  }

  /** the replay ended: appends the end card, then finishes the file */
  Finish(): void {
    if (this.state === 'waiting') {
      this.Abort();
      return;
    }
    if (this.state !== 'recording') return;
    const now = performance.now();
    this.replayDuration_ms = now - this.firstFrameAt;
    if (this.replayDuration_ms < MIN_REPLAY_MS || this.goalAt < 0 || now - this.goalAt < MIN_AFTER_GOAL_MS) {
      this.keep = false;
      this.StopRecorder();
      return;
    }
    if (!this.thumbnail) this.TakeThumbnail();
    this.state = 'outro';
    if (active === this) active = null;
    // NEW: the sound fades out under the end card (the match resumes meanwhile)
    if (this.withAudio) this.sound?.FadeOut((OUTRO_MS - 150) / 1000);
    try {
      this.PlayOutro();
    } catch (e) {
      console.warn('goal clip: end card failed', e);
      this.StopRecorder();
    }
  }

  /** drops the recording */
  Abort(): void {
    if (this.state === 'done') return;
    this.keep = false;
    if (this.recorder && this.recorder.state !== 'inactive') this.StopRecorder();
    else this.Complete(null);
  }

  /** NEW: a started MediaRecorder for the stream (with the sound track when possible), or throws */
  protected StartRecorder(video: MediaStream, width: number, height: number): MediaRecorder {
    const videoBitsPerSecond = ClipBitrate(width, height, CLIP_FPS);
    const track = this.av ? this.av.sound.Start() : null;
    if (this.av && track) {
      // both tracks exist before the recorder starts: picture and sound start together
      try {
        const stream = new MediaStream([...video.getVideoTracks(), track]);
        const recorder = new MediaRecorder(stream, { mimeType: this.av.mimeType, videoBitsPerSecond, audioBitsPerSecond: CLIP_AUDIO_BITRATE });
        this.Listen(recorder);
        recorder.start();
        this.withAudio = true;
        return recorder;
      } catch (e) {
        console.warn('goal clip: recording with sound failed, video only', e);
      }
    }
    this.sound?.Dispose();
    this.sound = null;
    this.withAudio = false;
    const recorder = new MediaRecorder(video, { mimeType: this.mimeType, videoBitsPerSecond });
    this.Listen(recorder);
    recorder.start();
    return recorder;
  }

  protected Listen(recorder: MediaRecorder): void {
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    recorder.onstop = () => this.OnStopped();
    recorder.onerror = (e) => {
      console.warn('goal clip: recorder error', e);
      this.keep = false;
      this.Complete(null);
    };
  }

  protected Begin(source: HTMLCanvasElement): boolean {
    try {
      const { width, height } = ClipOutputSize(source.width, source.height);
      const canvas = MakeCanvas(width, height);
      // kept in the document (out of sight): some browsers only capture attached canvases
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:fixed;left:-10000px;top:0;width:4px;height:4px;opacity:0;pointer-events:none;';
      document.body.appendChild(canvas);
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('no 2D context');
      ctx.imageSmoothingQuality = 'high';
      this.canvas = canvas;
      this.ctx = ctx;
      this.overlay = new ClipOverlay(width, height, this.info, this.logos);
      this.stream = canvas.captureStream(CLIP_FPS);
      this.recorder = this.StartRecorder(this.stream, width, height);
      this.state = 'recording';
      this.firstFrameAt = performance.now();
      if (this.goalAt >= 0 && this.withAudio) this.sound?.MarkGoal();
      return true;
    } catch (e) {
      console.warn('goal clip: recording unavailable', e);
      this.Abort();
      return false;
    }
  }

  protected PlayOutro(): void {
    const canvas = this.canvas!;
    const ctx = this.ctx!;
    const w = canvas.width;
    const h = canvas.height;
    // the last replay frame (with its overlay) stays under the end card
    const still = MakeCanvas(w, h);
    still.getContext('2d')!.drawImage(canvas, 0, 0);
    const card = this.overlay!.BuildEndCard();
    const u = this.overlay!.u;
    const lineY = this.overlay!.endLineY;
    const start = performance.now();
    const tick = () => {
      this.timer = null;
      if (this.state !== 'outro') return;
      const t = performance.now() - start;
      const a = Math.min(1, t / OUTRO_FADE_MS);
      ctx.globalAlpha = 1;
      ctx.drawImage(still, 0, 0);
      ctx.fillStyle = `rgba(6, 12, 9, ${0.8 * a})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = a;
      ctx.drawImage(card, 0, 0);
      // a growing accent line keeps every outro frame different (the stream only sends changes)
      const line = Math.min(1, t / OUTRO_MS) * 220 * u;
      ctx.fillStyle = ACCENT;
      ctx.fillRect((w - line) / 2, lineY, line, 3 * u);
      ctx.globalAlpha = 1;
      if (t >= OUTRO_MS) {
        this.StopRecorder();
        return;
      }
      this.timer = setTimeout(tick, 1000 / CLIP_FPS);
    };
    tick();
  }

  protected TakeThumbnail(): void {
    if (!this.canvas) return;
    try {
      const tw = 320;
      const th = Math.max(2, Math.round((this.canvas.height / this.canvas.width) * tw));
      const t = MakeCanvas(tw, th);
      const tctx = t.getContext('2d');
      if (!tctx) return;
      tctx.drawImage(this.canvas, 0, 0, tw, th);
      this.thumbnail = t.toDataURL('image/jpeg', 0.72);
    } catch {
      this.thumbnail = null;
    }
  }

  protected StopRecorder(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.state = 'stopping';
    try {
      if (this.recorder && this.recorder.state !== 'inactive') {
        this.recorder.stop();
        return;
      }
    } catch (e) {
      console.warn('goal clip: stop failed', e);
    }
    this.Complete(null);
  }

  protected OnStopped(): void {
    if (this.state === 'done') return;
    if (!this.keep || this.chunks.length === 0) {
      this.Complete(null);
      return;
    }
    const type = ClipContainerType(this.recorder?.mimeType || this.mimeType);
    const blob = new Blob(this.chunks, { type });
    if (blob.size === 0) {
      this.Complete(null);
      return;
    }
    this.Complete({
      id: 0,
      blob,
      mimeType: type,
      extension: ClipExtension(type),
      duration_ms: Math.round(this.replayDuration_ms + OUTRO_MS),
      width: this.canvas?.width ?? 0,
      height: this.canvas?.height ?? 0,
      info: this.info,
      thumbnail: this.thumbnail,
      audio: this.withAudio,
      goal_ms: Math.max(0, Math.round(this.goalAt - this.firstFrameAt)),
      outro_ms: Math.round(this.replayDuration_ms),
    });
  }

  protected Complete(clip: GoalClip | null): void {
    if (this.state === 'done') return;
    this.state = 'done';
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.sound?.Dispose();
    this.sound = null;
    this.canvas?.remove();
    this.canvas = null;
    this.ctx = null;
    this.overlay = null;
    this.chunks = [];
    if (active === this) active = null;
    this.resolveDone(clip);
  }
}

let active: GoalClipRecorder | null = null;

/**
 * Called by the app after every rendered match frame, while the WebGL drawing buffer is still
 * valid. Costs nothing unless a goal replay is being recorded.
 */
export function ClipFrameRendered(canvas: HTMLCanvasElement): void {
  if (active !== null) active.Frame(canvas);
}

/** NEW: the clip's sound and the format to record it in (null: video only) */
function ClipAudioFor(info: GoalClipInfo): { mimeType: string; sound: ClipSound } | null {
  const source = GetClipAudioSource();
  if (!source) return null;
  const mimeType = SupportedClipAVMimeType();
  if (!mimeType) return null;
  try {
    return { mimeType, sound: new ClipSound(source, info) };
  } catch (e) {
    console.warn('goal clip: sound unavailable', e);
    return null;
  }
}

/**
 * Starts recording the goal replay that is about to play (null when the browser cannot record).
 * Call Finish() on the recorder when the replay ends; the clip is added to the store when done.
 */
export function StartGoalClip(info: GoalClipInfo): GoalClipRecorder | null {
  const mime = SupportedClipMimeType();
  if (!mime) return null;
  if (active) active.Finish();
  const session = sessionID;
  const recorder = new GoalClipRecorder(info, mime, ClipAudioFor(info));
  active = recorder;
  SetClipPending(session, 1);
  void recorder.done.then((clip) => {
    if (clip) {
      const stored = AddGoalClip(clip, session);
      if (stored) {
        track('clip_recorded', {
          format: clip.extension,
          seconds: Math.round(clip.duration_ms / 1000),
          kb: Math.round(clip.blob.size / 1024),
          height: clip.height,
          audio: clip.audio,
        });
      }
    }
    SetClipPending(session, -1);
  });
  return recorder;
}
