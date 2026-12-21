import { beforeEach, describe, expect, it } from 'vitest';
import {
  AddGoalClip,
  BeginClipSession,
  CLIP_MIME_CANDIDATES,
  ClipBitrate,
  ClipContainerType,
  ClipExtension,
  ClipFileName,
  ClipLabel,
  ClipOutputSize,
  ClipShareText,
  ClipShareTitle,
  FormatClipDuration,
  GetClipSession,
  GetGoalClips,
  MAX_CLIPS,
  OnGoalClipsChanged,
  PendingGoalClips,
  PickClipMimeType,
  ReleaseGoalClips,
  SetClipPending,
  StartGoalClip,
  SupportedClipMimeType,
  type GoalClip,
  type GoalClipInfo,
} from '../src/app/clips';

const info: GoalClipInfo = {
  homeName: 'NOR',
  awayName: 'SOU',
  homeGoals: 2,
  awayGoals: 1,
  homeColor: 'rgb(200, 30, 30)',
  awayColor: 'rgb(255, 255, 255)',
  goalTeamID: 0,
  scorer: 'J. Bloggs',
  minute: 23,
};

function clip(n = 1): Omit<GoalClip, 'id'> {
  return {
    blob: new Blob([new Uint8Array(n)], { type: 'video/mp4' }),
    mimeType: 'video/mp4',
    extension: 'mp4',
    duration_ms: 8400,
    width: 1280,
    height: 720,
    info,
    thumbnail: null,
  };
}

describe('goal clip format selection', () => {
  it('prefers MP4/H.264, then generic MP4, then WebM', () => {
    expect(PickClipMimeType(() => true)).toBe('video/mp4;codecs=avc1');
    // Safari: plain mp4 only
    expect(PickClipMimeType((t) => t === 'video/mp4')).toBe('video/mp4');
    // Firefox / older Chrome: WebM
    expect(PickClipMimeType((t) => t.startsWith('video/webm'))).toBe('video/webm;codecs=vp9');
    expect(PickClipMimeType((t) => t === 'video/webm;codecs=vp8' || t === 'video/webm')).toBe('video/webm;codecs=vp8');
    expect(PickClipMimeType(() => false)).toBeNull();
    expect(CLIP_MIME_CANDIDATES[0].startsWith('video/mp4')).toBe(true);
  });

  it('survives isTypeSupported throwing', () => {
    expect(
      PickClipMimeType((t) => {
        if (t.includes('codecs')) throw new Error('unsupported');
        return t === 'video/webm';
      }),
    ).toBe('video/webm');
  });

  it('derives container type, file extension and file name', () => {
    expect(ClipContainerType('video/mp4;codecs=avc1')).toBe('video/mp4');
    expect(ClipContainerType('video/webm; codecs="vp8"')).toBe('video/webm');
    expect(ClipExtension('video/mp4;codecs=avc1')).toBe('mp4');
    expect(ClipExtension('video/x-matroska;codecs=avc1')).toBe('webm');
    expect(ClipExtension('video/webm;codecs=vp9')).toBe('webm');
    expect(ClipFileName({ extension: 'mp4' })).toBe('football-career-goal.mp4');
    expect(ClipFileName({ extension: 'webm' })).toBe('football-career-goal.webm');
  });

  it('is unavailable without MediaRecorder (Node)', () => {
    expect(SupportedClipMimeType()).toBeNull();
    expect(StartGoalClip(info)).toBeNull();
  });
});

describe('goal clip output size', () => {
  it('fits landscape sources into 1280x720 without upscaling', () => {
    expect(ClipOutputSize(2560, 1440)).toEqual({ width: 1280, height: 720 });
    expect(ClipOutputSize(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(ClipOutputSize(1000, 562)).toEqual({ width: 1000, height: 562 });
    // ultra wide: width bound
    expect(ClipOutputSize(3440, 1440)).toEqual({ width: 1280, height: 534 });
  });

  it('fits portrait sources into 720x1280', () => {
    expect(ClipOutputSize(780, 1688)).toEqual({ width: 590, height: 1280 });
    expect(ClipOutputSize(1080, 1920)).toEqual({ width: 720, height: 1280 });
  });

  it('always has even dimensions (H.264)', () => {
    for (const [w, h] of [
      [1001, 563],
      [999, 1999],
      [3, 3],
      [0, 0],
    ]) {
      const s = ClipOutputSize(w, h);
      expect(s.width % 2).toBe(0);
      expect(s.height % 2).toBe(0);
      expect(s.width).toBeGreaterThanOrEqual(2);
      expect(s.height).toBeGreaterThanOrEqual(2);
    }
  });

  it('scales the bitrate with the size, within limits', () => {
    expect(ClipBitrate(1280, 720)).toBeGreaterThan(3_000_000);
    expect(ClipBitrate(1280, 720)).toBeLessThanOrEqual(5_000_000);
    expect(ClipBitrate(320, 180)).toBe(1_500_000);
  });
});

describe('goal clip texts', () => {
  it('labels the clip with scorer and minute', () => {
    expect(ClipLabel(info)).toBe("J. Bloggs 23'");
    expect(ClipLabel({ ...info, scorer: undefined, minute: undefined })).toBe('Goal');
    expect(ClipLabel({ ...info, ownGoal: true })).toBe("Own goal (J. Bloggs) 23'");
  });

  it('share texts carry the score but no player names', () => {
    expect(ClipShareTitle(info)).toBe('Goal! NOR 2–1 SOU');
    const text = ClipShareText(info);
    expect(text).toContain('NOR 2–1 SOU');
    expect(text).toContain("(23')");
    expect(text).toContain('Football Career');
    expect(text).not.toContain('Bloggs');
  });

  it('formats durations', () => {
    expect(FormatClipDuration(8400)).toBe('0:08');
    expect(FormatClipDuration(65_000)).toBe('1:05');
    expect(FormatClipDuration(-5)).toBe('0:00');
  });
});

describe('goal clip store', () => {
  beforeEach(() => {
    BeginClipSession();
  });

  it('keeps the last MAX_CLIPS clips of the current match', () => {
    for (let i = 1; i <= MAX_CLIPS + 2; i++) AddGoalClip(clip(i));
    const clips = GetGoalClips();
    expect(clips.length).toBe(MAX_CLIPS);
    expect(clips[0].blob.size).toBe(3);
    expect(clips[clips.length - 1].blob.size).toBe(MAX_CLIPS + 2);
    expect(new Set(clips.map((c) => c.id)).size).toBe(MAX_CLIPS);
  });

  it('drops clips and pending recordings of a finished match', () => {
    const old = GetClipSession();
    SetClipPending(old, 1);
    expect(PendingGoalClips()).toBe(1);
    BeginClipSession();
    expect(PendingGoalClips()).toBe(0);
    // the old match's recording finishes late: ignored
    expect(AddGoalClip(clip(), old)).toBeNull();
    SetClipPending(old, -1);
    expect(PendingGoalClips()).toBe(0);
    expect(GetGoalClips()).toEqual([]);
  });

  it('notifies listeners and releases clips', () => {
    let calls = 0;
    const off = OnGoalClipsChanged(() => calls++);
    AddGoalClip(clip());
    SetClipPending(GetClipSession(), 1);
    SetClipPending(GetClipSession(), -1);
    expect(calls).toBe(3);
    ReleaseGoalClips();
    expect(GetGoalClips()).toEqual([]);
    expect(calls).toBe(4);
    off();
    AddGoalClip(clip());
    expect(calls).toBe(4);
  });
});
