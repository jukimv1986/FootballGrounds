// NEW (not in the original game): the sound of the goal clips (src/app/clips.ts). While a clip
// records, the game's master output (the engine's crowd loops, ball and whistles plus the
// procedural crowd reactions, all after the game volume) is tapped into a
// MediaStreamAudioDestinationNode whose track joins the canvas track in the MediaRecorder.
//
// The match is paused during a goal replay, so the live mix only carries the crowd loops at their
// post-goal level (and whatever reactions are still fading): the replay itself is silent. To make
// the clip sound like the moment, the clip gets its own small mix on top of the tap:
//  - before the goal the tapped crowd is ducked and the home end's tension babble builds up;
//  - at the goal moment the crowd swells back and a roar (plus applause) plays, the same
//    procedural sounds as the live reactions (a clip-only CrowdMixer on the cached renders), or a
//    distant roar and a groan for an away goal, like the live director;
//  - the end card fades everything out (the resumed match never leaks into the clip).
// The clip is levelled to the default game volume (a quiet game still makes a normal clip), and a
// muted game (volume 0) makes a silent one.
//
// Cost: nothing outside replays (the tap is connected only while a clip records); the clip mixer
// exists only while its clip records and reuses the rendered crowd sounds (no rendering here).

import { CrowdMixer } from './atmosphere/crowdmixer';
import { CrowdReactionsEnabled, GameVolume } from './atmosphere/settings';
import type { GoalClipInfo } from './clips';

/** the game's audio: its context and master output (src/app/addons/clipaudio.ts sets it per match) */
export interface ClipAudioSource {
  context: AudioContext;
  output: AudioNode;
}

let source: ClipAudioSource | null = null;

/** the match's audio for the goal clips (null: clips are recorded without sound) */
export function SetClipAudioSource(context: AudioContext | null, output: AudioNode | null): void {
  source = context && output ? { context, output } : null;
}

/** the audio to record clips with, when it is usable right now (a running context) */
export function GetClipAudioSource(): ClipAudioSource | null {
  if (!source) return null;
  try {
    if (source.context.state !== 'running') return null;
    if (typeof source.context.createMediaStreamDestination !== 'function') return null;
  } catch {
    return null;
  }
  return source;
}

// ----- pure helpers (unit tested)

/**
 * Gain that levels a clip to the default game volume (0.5). The engine scales its sounds by
 * audio_volume and the master by min(1, 2 * audio_volume) (src/engine/audio/webaudio.ts), and the
 * crowd reactions follow the same law: undoing both keeps clips equally loud at any volume.
 * Volume 0 stays silent; very low volumes are lifted at most 12 dB.
 */
export function ClipVolumeCompensation(volume: number): number {
  if (!Number.isFinite(volume) || volume <= 0) return 0;
  const v = Math.min(1, volume);
  return Math.min(4, 1 / (2 * v * Math.min(1, 2 * v)));
}

/** the tapped game mix before the goal moment (the crowd swells back to 1 at the goal) */
export const CLIP_BED_BEFORE_GOAL = 0.5;
/** the home end's tension babble while the attack builds up (0 .. 1) */
export const CLIP_TENSION_BEFORE_GOAL = 0.55;
/** level of the clip's crowd reactions at the default volume (the live add-on's CROWD_LEVEL) */
const CLIP_CROWD_LEVEL = 0.4;
/** swell time constant at the goal moment (s) */
const GOAL_SWELL_S = 0.1;

// ----- the clip's audio track

/** the sound of one clip: tap + clip mix into a MediaStream track (created per clip) */
export class ClipSound {
  protected ctx: AudioContext;
  protected dest: MediaStreamAudioDestinationNode;
  /** the tapped game mix (ducked before the goal) */
  protected bed: GainNode;
  /** everything, levelled to the default volume (fades out with the end card) */
  protected out: GainNode;
  protected mixer: CrowdMixer | null = null;
  protected tapped = false;
  protected goal = false;
  protected disposed = false;

  constructor(
    protected source: ClipAudioSource,
    protected info: GoalClipInfo,
  ) {
    const ctx = source.context;
    this.ctx = ctx;
    this.dest = ctx.createMediaStreamDestination();
    this.out = ctx.createGain();
    this.out.gain.value = ClipVolumeCompensation(GameVolume());
    this.bed = ctx.createGain();
    this.bed.gain.value = CLIP_BED_BEFORE_GOAL;
    this.bed.connect(this.out);
    this.out.connect(this.dest);
    if (CrowdReactionsEnabled()) {
      try {
        // the clip's reactions mixed like the live ones (they also go through the master: 2v * min(1, 2v))
        const level = () => {
          const v = GameVolume();
          return CLIP_CROWD_LEVEL * 2 * v * Math.min(1, 2 * v);
        };
        const mixer = new CrowdMixer(ctx, this.out, { level, useWorker: false });
        // only the sounds this context already rendered for the match (never renders here)
        if (mixer.IsReady('roar')) this.mixer = mixer;
        else mixer.Dispose();
      } catch (e) {
        console.warn('goal clip: crowd mix unavailable', e);
        this.mixer = null;
      }
    }
  }

  /** the audio track to record (call when the recording starts: connects the tap) */
  Start(): MediaStreamTrack | null {
    if (this.disposed) return null;
    const track = this.dest.stream.getAudioTracks()[0] ?? null;
    if (!track) return null;
    if (!this.tapped) {
      this.source.output.connect(this.bed);
      this.tapped = true;
    }
    this.mixer?.SetTension(CLIP_TENSION_BEFORE_GOAL);
    return track;
  }

  /** the goal is on screen: the crowd swells and roars */
  MarkGoal(): void {
    if (this.disposed || this.goal) return;
    this.goal = true;
    const now = this.ctx.currentTime;
    this.bed.gain.cancelScheduledValues(now);
    this.bed.gain.setTargetAtTime(1, now, GOAL_SWELL_S);
    const mixer = this.mixer;
    if (!mixer) return;
    mixer.SetTension(0);
    if (this.info.goalTeamID === 0) {
      mixer.Play('roar', { gain: 1, rate: 0.98 + Math.random() * 0.05 });
      mixer.Play('applause', { gain: 0.7, delay: 2.2 });
    } else {
      // the away end celebrates, the home end groans (as in the match)
      mixer.Play('roar', { gain: 0.5, distant: true });
      mixer.Play('groan', { gain: 0.5, delay: 0.35 });
    }
  }

  /** fades the clip out over `duration_s` (the end card) */
  FadeOut(duration_s: number): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + Math.max(0.05, duration_s));
  }

  /** disconnects the tap and releases the clip mix */
  Dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.tapped) {
      try {
        // only this connection: the master keeps playing to the speakers
        this.source.output.disconnect(this.bed);
      } catch {
        // already disconnected
      }
      this.tapped = false;
    }
    this.mixer?.Dispose();
    this.mixer = null;
    for (const node of [this.bed, this.out]) {
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
    }
    for (const track of this.dest.stream.getTracks()) track.stop();
  }
}
