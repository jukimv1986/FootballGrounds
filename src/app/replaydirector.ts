// Goal replays. The C++ game answered Match::sig_OnExtendedReplayMoment (6 s after a goal, with
// the match paused) with its replay page, which auto-ran the replay buffer at real-time speed
// from the "cam 1" replay camera and unpaused the match when done (GameplayFootball src/menu/ingame/
// replaymenu.cpp, gamepage.cpp). This reproduces that flow for the browser runtime; the pass or
// shot button skips the replay.
//
// NEW: the replay is centred on the goal (build-up, goal, a little celebration) instead of the
// last 7 s of the buffer (which showed 1 s before the goal and 6 s of celebration), and every
// replay is also recorded as a shareable goal clip (src/app/clips.ts). A small chip under the
// replay badge shows the recording, then turns into a "Share clip" button for a few seconds once
// the clip is ready (mouse / touch, or the otherwise unused Select function: Backspace / the
// pad's Select button; it never takes the focus or the pass / shot keys).

import { clamp } from '../engine/base/math/mathutils';
import { GetControllers, GetScheduler } from '../game/globals';
import { e_ButtonFunction, e_HIDeviceType } from '../game/hid/ihidevice';
import { HIDKeyboard, KeyCodeLabel } from '../game/hid/keyboard';
import type { Match } from '../game/onthepitch/match';
import { ShareGoalClip, ShareIcon } from '../ui/clipshare';
import { dataUrl } from '../ui/dom';
import { BeginClipSession, StartGoalClip, type GoalClip, type GoalClipInfo, type GoalClipRecorder } from './clips';
import { MatchMinute } from './matchstats';

const replayCam = 1;
/** Match raises the replay moment this long after the goal (goalScoredTimer === 6000) */
const goalToReplayMoment_ms = 6000;
/** NEW: the part of the replay buffer (10 s) that is shown, around the goal */
const replayBeforeGoal_ms = 3500;
const replayAfterGoal_ms = 3200;
/**
 * NEW: the replay camera set by the first rendered replay frame reaches the screen a few steps
 * later (camera buffers, 20 ms smoothing): the clip starts after that
 */
const clipStartDelaySteps = 4;
/** how long the "Share clip" button stays after the replay */
const shareChipTime_ms = 10000;

/**
 * NEW: time of the oldest frame in the match's replay buffer. It holds 1000 rendered frames, so on
 * displays above 100 Hz it covers less than 10 s. (Reads Match.replay: there is no getter.)
 */
function OldestReplayFrame_ms(match: Match): number {
  try {
    const first = (match as unknown as { replay?: { size(): number; TimeAt(i: number): number }[] }).replay?.[0];
    return first && first.size() > 0 ? first.TimeAt(0) : 0;
  } catch {
    return 0;
  }
}

function TeamColor(c: { coords: readonly number[] }): string {
  const v = (i: number) => Math.round(clamp(c.coords[i] ?? 0, 0, 255));
  return `rgb(${v(0)}, ${v(1)}, ${v(2)})`;
}

/** NEW: scoreline, scorer and minute of the goal being replayed (for the clip overlay) */
export function GoalClipInfoOf(match: Match): GoalClipInfo {
  const md = match.GetMatchData();
  const goalTeamID = match.GetLastGoalTeamID() === 1 ? 1 : 0;
  const team = (id: 0 | 1) => md.GetTeamData(id);
  const short = (id: 0 | 1) => {
    const t = team(id);
    return (t.GetShortName() || t.GetName().substring(0, 3)).toUpperCase();
  };
  // same path rule as the in-match scoreboard (src/game/menu/ingame/scoreboard.ts)
  const logo = (id: 0 | 1) => {
    const url = team(id).GetLogoUrl();
    if (!url) return undefined;
    return dataUrl(url.startsWith('databases/') || url.startsWith('media/') ? url : 'databases/default/' + url);
  };
  const info: GoalClipInfo = {
    homeName: short(0),
    awayName: short(1),
    homeGoals: md.GetGoalCount(0),
    awayGoals: md.GetGoalCount(1),
    homeColor: TeamColor(team(0).GetColor1()),
    awayColor: TeamColor(team(1).GetColor1()),
    goalTeamID,
  };
  try {
    info.homeLogo = logo(0);
    info.awayLogo = logo(1);
    info.minute = MatchMinute(match.GetMatchTime_ms(), match.GetMatchPhase());
    const scorer = match.GetLastGoalScorer();
    if (scorer) {
      const data = scorer.GetPlayerData();
      const first = data.GetFirstName();
      const last = data.GetLastName();
      if (last) info.scorer = first ? `${first.charAt(0)}. ${last}` : last;
      info.ownGoal = scorer.GetTeamID() !== goalTeamID;
    }
  } catch {
    // the overlay works without scorer and minute
  }
  return info;
}

export class ReplayDirector {
  protected active = false;
  protected viewTime_ms = 0;
  protected minTime_ms = 0;
  protected maxTime_ms = 0;
  /** NEW: the replay ends here (shortly after the goal) */
  protected endTime_ms = 0;
  protected clipDelaySteps = 0;
  protected badge: HTMLElement | null = null;
  // NEW: goal clip recording
  protected clip: GoalClipRecorder | null = null;
  protected goalTime_ms = 0;
  protected goalMarked = false;
  protected chip: HTMLElement | null = null;
  protected chipTimer: ReturnType<typeof setTimeout> | null = null;
  /** the clip the "Share clip" button shares (while it is shown) */
  protected readyClip: GoalClip | null = null;
  protected exited = false;
  protected readonly slot = (): void => this.Start();

  constructor(protected match: Match, protected hudParent: HTMLElement | null = typeof document !== 'undefined' ? document.getElementById('hud') : null) {
    match.sig_OnExtendedReplayMoment.connect(this.slot);
    // NEW: a new match: the previous match's clips are released
    BeginClipSession();
  }

  IsActive(): boolean {
    return this.active;
  }

  protected Start(): void {
    if (this.active) return;
    const match = this.match;
    this.active = true;
    match.SetAutoUpdateIngameCamera(false);
    this.minTime_ms = Math.max(10, match.GetActualTime_ms() - match.GetReplaySize_ms(), OldestReplayFrame_ms(match));
    this.maxTime_ms = Math.max(10, match.GetActualTime_ms() - 10);
    // NEW: from a few seconds before the goal to a few seconds after it
    this.goalTime_ms = match.GetActualTime_ms() - goalToReplayMoment_ms;
    this.viewTime_ms = clamp(this.goalTime_ms - replayBeforeGoal_ms, this.minTime_ms, this.maxTime_ms);
    this.endTime_ms = clamp(this.goalTime_ms + replayAfterGoal_ms, Math.min(this.maxTime_ms, this.viewTime_ms + 3000), this.maxTime_ms);
    this.Feed();
    this.ShowBadge(true);
    // NEW: record this replay as a goal clip
    this.goalMarked = false;
    this.clipDelaySteps = 0;
    this.clip = this.hudParent ? StartGoalClip(GoalClipInfoOf(match)) : null;
    if (this.clip) this.ShowRecordingChip();
  }

  /** one 10 ms game step: advances the replay at real-time speed */
  Step(): void {
    // NEW: Select shares the clip while the "Share clip" button is shown
    if (this.readyClip && this.Pressed(e_ButtonFunction.e_ButtonFunction_Select)) this.ShareReadyClip();
    if (!this.active) return;
    if (this.SkipPressed()) {
      this.Stop();
      return;
    }
    this.viewTime_ms += 10;
    if (this.viewTime_ms >= this.endTime_ms) {
      this.Stop();
      return;
    }
    if (this.clip) {
      // NEW: the replay camera is on screen: record from now on
      if (this.clip.FramesSeen() > 0 && ++this.clipDelaySteps >= clipStartDelaySteps) this.clip.Arm();
      // NEW: the goal is on screen: scorer caption + thumbnail
      if (!this.goalMarked && this.viewTime_ms >= this.goalTime_ms) {
        this.goalMarked = true;
        this.clip.MarkGoal();
      }
    }
    this.Feed();
  }

  /** ends the replay and resumes the match (C++ ReplayPage::OnClose) */
  Stop(): void {
    if (!this.active) return;
    const match = this.match;
    match.replayState.viewTime_ms = this.maxTime_ms;
    match.replayState.cam = replayCam;
    match.replayState.modifierValue = 0;
    match.replayState.dirty = true;
    GetScheduler().ResetTaskSequenceTime('game');
    match.SetAutoUpdateIngameCamera(true);
    match.Pause(false);
    this.active = false;
    this.ShowBadge(false);
    this.FinishClip();
  }

  Exit(): void {
    this.exited = true;
    this.match.sig_OnExtendedReplayMoment.disconnect(this.slot);
    this.ShowBadge(false);
    // NEW: an unfinished clip still completes (the result screen lists it when ready)
    this.clip?.Finish();
    this.clip = null;
    this.HideChip();
  }

  protected Feed(): void {
    const state = this.match.replayState;
    state.viewTime_ms = this.viewTime_ms;
    state.cam = replayCam;
    state.modifierValue = 0;
    state.dirty = true;
  }

  protected SkipPressed(): boolean {
    return this.Pressed(e_ButtonFunction.e_ButtonFunction_ShortPass) || this.Pressed(e_ButtonFunction.e_ButtonFunction_Shot);
  }

  protected Pressed(f: e_ButtonFunction): boolean {
    for (const c of GetControllers()) {
      if (c.GetButton(f) && !c.GetPreviousButtonState(f)) return true;
    }
    return false;
  }

  protected ShowBadge(show: boolean): void {
    if (!this.hudParent) return;
    if (show && !this.badge) {
      this.badge = document.createElement('div');
      this.badge.className = 'replay-badge';
      this.badge.innerHTML = '<span class="replay-badge__dot"></span>Replay<small>pass or shoot to skip</small>';
      this.hudParent.appendChild(this.badge);
    } else if (!show && this.badge) {
      this.badge.remove();
      this.badge = null;
    }
  }

  // ----- NEW: goal clips

  protected FinishClip(): void {
    const recorder = this.clip;
    this.clip = null;
    if (!recorder) return;
    recorder.Finish();
    if (this.chip) this.chip.querySelector('.clip-chip__label')!.textContent = 'Saving clip';
    void recorder.done.then((clip) => {
      if (this.exited || this.clip) return; // match over, or the next replay is being recorded
      if (clip) this.ShowShareChip(clip);
      else this.HideChip();
    });
  }

  protected ShowRecordingChip(): void {
    this.HideChip();
    if (!this.hudParent) return;
    const chip = document.createElement('div');
    chip.className = 'clip-chip clip-chip--recording';
    chip.setAttribute('role', 'status');
    chip.innerHTML = '<span class="clip-chip__dot" aria-hidden="true"></span><span class="clip-chip__label">Recording clip</span>';
    this.hudParent.appendChild(chip);
    this.chip = chip;
  }

  protected ShowShareChip(clip: GoalClip): void {
    this.HideChip();
    if (!this.hudParent) return;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'clip-chip clip-chip--ready';
    // never focusable: Space / Enter / the pass keys keep driving the match
    chip.tabIndex = -1;
    chip.setAttribute('aria-label', 'Share goal clip');
    chip.style.setProperty('--clip-chip-time', `${shareChipTime_ms}ms`);
    chip.append(ShareIcon());
    const label = document.createElement('span');
    label.className = 'clip-chip__label';
    label.textContent = 'Share clip';
    const key = document.createElement('kbd');
    key.className = 'clip-chip__key';
    key.textContent = SelectKeyLabel();
    const timer = document.createElement('span');
    timer.className = 'clip-chip__timer';
    timer.setAttribute('aria-hidden', 'true');
    chip.append(label, key, timer);
    chip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); // keeps the focus where it is
      e.stopPropagation();
    });
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.ShareReadyClip();
    });
    this.hudParent.appendChild(chip);
    this.chip = chip;
    this.readyClip = clip;
    this.chipTimer = setTimeout(() => this.HideChip(), shareChipTime_ms);
  }

  protected ShareReadyClip(): void {
    const clip = this.readyClip;
    this.HideChip();
    if (!clip) return;
    // the system share sheet covers the game: pause first (the pause menu resumes afterwards)
    void ShareGoalClip(clip, { beforeShareSheet: () => PauseMatchForShare() });
  }

  protected HideChip(): void {
    this.readyClip = null;
    if (this.chipTimer) clearTimeout(this.chipTimer);
    this.chipTimer = null;
    this.chip?.remove();
    this.chip = null;
  }
}

/** NEW: the Select control to show on the share button: the pad's button, else the key */
function SelectKeyLabel(): string {
  const controllers = GetControllers();
  if (controllers.some((c) => c.GetDeviceType() === e_HIDeviceType.e_HIDeviceType_Gamepad)) return 'Select';
  const keyboard = controllers.find((c): c is HIDKeyboard => c instanceof HIDKeyboard);
  const code = keyboard ? keyboard.GetFunctionMapping(e_ButtonFunction.e_ButtonFunction_Select) : 'Backspace';
  return code === 'Backspace' ? '⌫' : KeyCodeLabel(code);
}

/** opens the match's pause menu through its on-screen pause button (src/app/matchoverlay.ts) */
function PauseMatchForShare(): void {
  const pause = document.querySelector<HTMLButtonElement>('#match-overlay .mo-pause-button');
  if (pause && !pause.hidden) pause.click();
}
