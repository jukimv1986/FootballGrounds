// Match moments for the atmosphere add-ons (crowd reactions, commentary). The watcher polls the
// running match after every 10 ms step through its public API (plus the goal post sound's play
// counter), and turns state changes into moments:
//
//  - shots: MatchData.GetShots(team) increases (the humanoid counts every struck shot), or a
//    header towards goal from the attacking third. The shooter is the team's last toucher; the
//    ball's own trajectory prediction (Ball.Predict, 3 s) says where it is heading: on target,
//    close (within ~1.8 m of a post / 1 m over the bar), off target or short
//  - outcome of a shot: the opposing goalkeeper touches it (save: catch or parry), an outfield
//    defender touches it (block), it hits the woodwork, it crosses the end line (near miss / miss,
//    by how far from the goal frame) or it goes in (the goal event)
//  - woodwork: the goal post sound is poked (Ball plays it when the ball bounces off a post or the
//    bar), else geometry; reported 250 ms later unless the ball went in off it
//  - attacks: controlled possession reaches the final third (a counter when the ball was won in the
//    own half moments before) or the box; a continuous danger level (0 .. 1) for the crowd
//  - set pieces: the referee buffer gets a new stoppage: corner, free kick after a foul (with the
//    offender and whether it is in shooting range), offside (a free kick without a foul), penalty
//  - advantage: a foul is noted while play goes on; tackles: the ball is won with a standing or
//    sliding tackle
//  - goals and cards come from the stats collector's events (consistent with the scoreboard and the
//    result), with context: equaliser, go-ahead, late, comeback, hat-trick, set piece, long range
//  - kick-offs, half time and full time (phase changes), time checks late on, calm spells
//
// Everything reads a structural view of the match (WatchedMatch), so tests can drive it with fakes.

import { e_FunctionType, e_MatchPhase, e_PlayerRole, e_SetPiece, goalHalfWidth, goalHeight, lineHalfW, pitchHalfW } from '../../game/gamedefines';
import type { MatchEvent } from '../matchsession';
import { MatchMinute } from '../matchstats';

// ----- the parts of the match the watcher reads

export interface WVector {
  readonly coords: readonly number[];
}

export interface WPlayer {
  GetTeamID(): number;
  GetPlayerData(): { GetDatabaseID(): number };
  GetPosition(): WVector;
  GetLastTouchTime_ms(): number;
  GetCurrentFunctionType(): e_FunctionType;
  GetFormationEntry?(): { role: e_PlayerRole };
}

export interface WTeam {
  GetSide(): number;
  GetLastTouchPlayer(): WPlayer | null;
  GetGoalie?(): WPlayer | null;
}

export interface WBall {
  Predict(predictTime_ms: number): WVector;
  GetMovement(): WVector;
}

export interface WRefereeBuffer {
  active: boolean;
  desiredSetPiece: e_SetPiece;
  teamID: number;
  stopTime: number;
  restartPos: WVector;
}

export interface WReferee {
  GetBuffer(): WRefereeBuffer;
  GetCurrentFoulType(): number;
  GetCurrentFoulPlayer(): WPlayer | null;
}

export interface WMatchData {
  GetGoalCount(teamID: number): number;
  GetShots(teamID: number): number;
  GetScenario?(): { startMinute: number } | null;
}

export interface WatchedMatch {
  GetBall(): WBall;
  GetTeam(teamID: number): WTeam;
  GetReferee(): WReferee;
  GetMatchData(): WMatchData;
  GetMatchPhase(): e_MatchPhase;
  IsInPlay(): boolean;
  IsInSetPiece(): boolean;
  GetPause?(): boolean;
  GetMatchTime_ms(): number;
  GetActualTime_ms(): number;
  GetBestPossessionTeamID(): number;
  GetDesignatedPossessionPlayer(): WPlayer | null;
  GetBallRetainer?(): WPlayer | null;
  IsGameOver?(): boolean;
}

// ----- moments

export type MomentType =
  | 'kickoff'
  | 'attack'
  | 'boxentry'
  | 'shot'
  | 'save'
  | 'block'
  | 'nearmiss'
  | 'miss'
  | 'woodwork'
  | 'goal'
  | 'owngoal'
  | 'foul'
  | 'advantage'
  | 'yellow'
  | 'secondyellow'
  | 'red'
  | 'corner'
  | 'penalty'
  | 'offside'
  | 'tackle'
  | 'halftime'
  | 'fulltime'
  | 'calm'
  | 'timecheck';

export interface GoalContext {
  /** score before the goal (home, away) */
  before: [number, number];
  /** goals by the scorer in this match, this one included (0 for own goals) */
  scorerGoals: number;
  firstGoal: boolean;
  equaliser: boolean;
  goAhead: boolean;
  /** the scoring team now leads by 2+ (was already ahead) */
  extendsLead: boolean;
  /** still behind after it */
  consolation: boolean;
  /** came from 2+ down to level or ahead, or from behind to ahead */
  comeback: boolean;
  late: boolean;
  setPiece?: 'penalty' | 'corner' | 'freekick';
  longRange: boolean;
  header: boolean;
  offWoodwork: boolean;
  assistID?: number;
}

export interface MatchMoment {
  type: MomentType;
  /**
   * the team the moment belongs to: the attacking / shooting / scoring team, the team awarded a
   * set piece (foul, corner, penalty: the fouled team), the team caught offside, the carded
   * player's team, the tackler's team
   */
  teamID: 0 | 1;
  /** main player (database id): shooter, scorer, offender, carded player, tackler */
  playerID?: number;
  /** second player: the goalkeeper (save), the assist (goal), the player dispossessed (tackle) */
  otherID?: number;
  minute: number;
  /** match actual time (ms, stops while paused) */
  time_ms: number;
  /** score after the moment (home, away) */
  score: [number, number];
  /**
   * kickoff: start | second | restart | scenario; attack: counter; shot: on | close | off | short;
   * save: catch | parry; nearmiss / miss: wide | over; woodwork: post | bar; foul: card | penalty;
   * timecheck: the minute ("80", "85", "89") or "stoppage"
   */
  detail?: string;
  /** shot distance (m) */
  distance?: number;
  /** 0 .. 1: how big the chance was (shots and their outcomes) */
  quality?: number;
  /** free kick in shooting range */
  dangerous?: boolean;
  /** a header (shots and their outcomes) */
  header?: boolean;
  goal?: GoalContext;
}

export type MomentListener = (moment: MatchMoment) => void;

// ----- geometry

const endLineX = pitchHalfW + lineHalfW + 0.11;
const boxDepth = 16.5;
const boxHalfWidth = 20.15;
const finalThird = (pitchHalfW * 2) / 3;
const longRange_m = 25;

/** where a ball crossing the end line passed the goal: inside, close or off */
export function ClassifyGoalLineCrossing(y: number, z: number): 'in' | 'close' | 'off' {
  const ay = Math.abs(y);
  if (ay < goalHalfWidth && z < goalHeight) return 'in';
  const wide = ay - goalHalfWidth;
  const over = z - goalHeight;
  if ((wide < 1.8 && z < goalHeight + 1.0) || (over < 1.0 && ay < goalHalfWidth + 1.0)) return 'close';
  return 'off';
}

/** 0 .. 1 chance quality from the shot distance, the angle to goal and where it was heading */
export function ChanceQuality(distance: number, lateral: number, heading: 'on' | 'close' | 'off' | 'short'): number {
  const dist = Math.min(1, Math.max(0, 1 - (distance - 6) / 24));
  const angle = Math.min(1, Math.max(0, 1 - Math.max(0, Math.abs(lateral) - 5) / 18));
  const aim = heading === 'on' ? 1 : heading === 'close' ? 0.75 : heading === 'short' ? 0.3 : 0.35;
  return Math.min(1, Math.max(0, dist * 0.55 + angle * 0.15 + aim * 0.3)) * (heading === 'off' ? 0.6 : 1);
}

interface Touch {
  player: WPlayer;
  teamID: 0 | 1;
  time_ms: number;
  functionType: e_FunctionType;
}

interface PendingShot {
  teamID: 0 | 1;
  playerID?: number;
  time_ms: number;
  distance: number;
  heading: 'on' | 'close' | 'off' | 'short';
  quality: number;
  header: boolean;
}

interface Possession {
  teamID: 0 | 1;
  since_ms: number;
  /** distance of the ball from the goal this team attacks, when it won the ball */
  wonAtDistance: number;
}

const DB = (p: WPlayer | null | undefined): number | undefined => {
  try {
    return p ? p.GetPlayerData().GetDatabaseID() : undefined;
  } catch {
    return undefined;
  }
};

export class MatchWatcher {
  protected match: WatchedMatch;
  protected listeners: MomentListener[] = [];
  protected seenEvents = new WeakSet<MatchEvent>();
  protected pendingEvents: MatchEvent[] = [];
  protected disabled = new Set<string>();
  protected lastStepTime = -1;

  // phase / kick-offs
  protected phase: e_MatchPhase | null = null;
  protected inSetPiece = false;
  protected kickoffs = 0;
  protected secondHalfKickedOff = false;
  protected fullTimeSent = false;
  protected halfTimeSent = false;
  protected scenarioStart: number | null = null;
  protected lastSetPiece: { type: e_SetPiece; teamID: number; taken_ms: number } | null = null;
  protected timechecks = new Set<string>();

  // score
  protected score: [number, number] = [0, 0];
  protected maxDeficit: [number, number] = [0, 0];
  protected goalsByPlayer = new Map<number, number>();
  protected yellows = new Map<number, number>();
  protected swallowRed = new Map<number, number>();

  // ball / touches
  protected prevBall: [number, number, number] | null = null;
  protected prevInPlay = false;
  protected shots: [number, number] = [0, 0];
  protected lastTouch: [{ player: WPlayer | null; time: number }, { player: WPlayer | null; time: number }] = [
    { player: null, time: -1 },
    { player: null, time: -1 },
  ];
  protected recentTouches: Touch[] = [];
  protected pendingShot: PendingShot | null = null;
  protected lastShot: PendingShot | null = null;
  protected woodworkCount = -1;
  protected woodwork: { time_ms: number; teamID: 0 | 1; detail: string } | null = null;
  protected lastWoodwork_ms = -1e9;
  protected lastGoal_ms = -1e9;

  // possession / danger
  protected possession: Possession | null = null;
  protected danger = 0;
  protected dangerTeam: 0 | 1 = 0;
  protected lastAttack_ms: [number, number] = [-1e9, -1e9];
  protected lastBoxEntry_ms = -1e9;
  protected inBox = false;
  protected inFinalThird = false;
  protected lastBusy_ms = 0;
  protected lastCalm_ms = -1e9;

  // referee
  protected lastStopTime: number;
  protected foulSeen: { type: number; time_ms: number; offender: WPlayer | null; reported: boolean } | null = null;

  constructor(match: WatchedMatch) {
    this.match = match;
    let stop = -1;
    this.Guard('init', () => {
      const md = match.GetMatchData();
      this.score = [md.GetGoalCount(0), md.GetGoalCount(1)];
      this.shots = [md.GetShots(0), md.GetShots(1)];
      this.maxDeficit = [Math.max(0, this.score[1] - this.score[0]), Math.max(0, this.score[0] - this.score[1])];
      const scenario = md.GetScenario?.();
      if (scenario) this.scenarioStart = scenario.startMinute;
      // the opening kick-off is already in the buffer
      stop = match.GetReferee().GetBuffer().stopTime;
      this.woodworkCount = this.GoalpostPokes();
    });
    this.lastStopTime = stop;
    // touches from here on are new
    this.Guard('touches', () => {
      for (const teamID of [0, 1] as const) {
        const player = match.GetTeam(teamID).GetLastTouchPlayer();
        this.lastTouch[teamID] = { player, time: player ? player.GetLastTouchTime_ms() : -1 };
      }
    });
  }

  Subscribe(listener: MomentListener): () => void {
    this.listeners.push(listener);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /** attack danger (0 .. 1) of the team with the ball (smoothed) */
  GetDanger(): { teamID: 0 | 1; level: number } {
    return { teamID: this.dangerTeam, level: this.danger };
  }

  GetScore(): [number, number] {
    return [this.score[0], this.score[1]];
  }

  protected Guard(name: string, fn: () => void): void {
    if (this.disabled.has(name)) return;
    try {
      fn();
    } catch (error) {
      this.disabled.add(name);
      console.warn(`MatchWatcher: '${name}' disabled`, error);
    }
  }

  protected Now(): number {
    return this.match.GetActualTime_ms();
  }

  protected Minute(): number {
    try {
      return MatchMinute(this.match.GetMatchTime_ms(), this.match.GetMatchPhase());
    } catch {
      return 0;
    }
  }

  protected Emit(moment: Omit<MatchMoment, 'minute' | 'time_ms' | 'score'> & Partial<Pick<MatchMoment, 'minute' | 'time_ms' | 'score'>>): void {
    const full: MatchMoment = { minute: this.Minute(), time_ms: this.Now(), score: [this.score[0], this.score[1]], ...moment };
    if (full.type !== 'calm' && full.type !== 'attack' && full.type !== 'timecheck' && full.type !== 'tackle' && full.type !== 'advantage') this.lastBusy_ms = full.time_ms;
    for (const listener of [...this.listeners]) {
      try {
        listener(full);
      } catch (e) {
        console.warn('MatchWatcher listener failed', e);
      }
    }
  }

  /** goal / card events from the stats collector (each event object once, emitted in the next Step) */
  OnEvent(event: MatchEvent): void {
    if (this.seenEvents.has(event)) return;
    this.seenEvents.add(event);
    this.pendingEvents.push(event);
  }

  /** call after every game step (several callers: each step is processed once) */
  Step(): void {
    const m = this.match;
    if (m.GetPause?.()) return;
    const now = this.Now();
    if (now === this.lastStepTime) return;
    this.lastStepTime = now;

    this.Guard('phase', () => this.PollPhase());
    this.Guard('touches', () => this.PollTouches());
    this.Guard('shots', () => this.PollShots());
    this.Guard('woodwork', () => this.PollWoodwork());
    this.Guard('ball', () => this.PollBall());
    this.Guard('referee', () => this.PollReferee());
    this.Guard('attack', () => this.PollAttack());
    this.Guard('time', () => this.PollTime());
    this.Guard('events', () => this.FlushEvents());
  }

  // ----- phase, kick-offs, half time, full time

  protected PollPhase(): void {
    const m = this.match;
    const phase = m.GetMatchPhase();
    if (this.phase !== null && phase !== this.phase) {
      if (this.phase === e_MatchPhase.e_MatchPhase_1stHalf && phase === e_MatchPhase.e_MatchPhase_2ndHalf && !this.halfTimeSent) {
        this.halfTimeSent = true;
        this.pendingShot = null;
        this.Emit({ type: 'halftime', teamID: 0, minute: 45 });
      }
      if (this.phase === e_MatchPhase.e_MatchPhase_2ndHalf && phase >= e_MatchPhase.e_MatchPhase_1stExtraTime) this.FullTime();
    }
    this.phase = phase;
    if (m.IsGameOver?.()) this.FullTime();

    const inSetPiece = m.IsInSetPiece();
    if (this.inSetPiece && !inSetPiece) {
      // a set piece was taken
      const buffer = m.GetReferee().GetBuffer();
      const type = buffer.desiredSetPiece;
      this.lastSetPiece = { type, teamID: buffer.teamID, taken_ms: this.Now() };
      if (type === e_SetPiece.e_SetPiece_KickOff) {
        let detail = 'restart';
        if (this.kickoffs === 0) detail = this.scenarioStart !== null && this.scenarioStart > 0 ? 'scenario' : phase === e_MatchPhase.e_MatchPhase_2ndHalf ? 'second' : 'start';
        else if (phase === e_MatchPhase.e_MatchPhase_2ndHalf && !this.secondHalfKickedOff && this.halfTimeSent) detail = 'second';
        if (phase === e_MatchPhase.e_MatchPhase_2ndHalf && (detail === 'second' || detail === 'scenario')) this.secondHalfKickedOff = true;
        this.kickoffs++;
        this.lastBusy_ms = this.Now();
        this.Emit({ type: 'kickoff', teamID: buffer.teamID === 1 ? 1 : 0, detail });
      }
    }
    this.inSetPiece = inSetPiece;
  }

  protected FullTime(): void {
    if (this.fullTimeSent) return;
    this.fullTimeSent = true;
    this.pendingShot = null;
    this.Emit({ type: 'fulltime', teamID: 0, minute: 90 });
  }

  // ----- touches, tackles, possession

  protected PollTouches(): void {
    const m = this.match;
    const fresh: Touch[] = [];
    for (const teamID of [0, 1] as const) {
      const player = m.GetTeam(teamID).GetLastTouchPlayer();
      if (!player) continue;
      const time = player.GetLastTouchTime_ms();
      const rec = this.lastTouch[teamID];
      if (player !== rec.player || time > rec.time) {
        rec.player = player;
        rec.time = time;
        fresh.push({ player, teamID, time_ms: time, functionType: player.GetCurrentFunctionType() });
      }
    }
    if (fresh.length > 1) fresh.sort((a, b) => a.time_ms - b.time_ms);
    for (const touch of fresh) this.OnTouch(touch);
  }

  protected OnTouch(touch: Touch): void {
    const previous = this.recentTouches.length > 0 ? this.recentTouches[this.recentTouches.length - 1] : null;
    this.recentTouches.push(touch);
    if (this.recentTouches.length > 24) this.recentTouches.shift();

    // the shot in flight is resolved by the next player to touch it
    const shot = this.pendingShot;
    if (shot && touch.time_ms > shot.time_ms) {
      if (touch.teamID !== shot.teamID) {
        this.pendingShot = null;
        if (this.IsGoalkeeper(touch.player)) {
          if (shot.heading === 'on' || shot.heading === 'close' || shot.quality > 0.45) {
            const retainer = this.match.GetBallRetainer?.();
            const caught = retainer === touch.player || touch.functionType === e_FunctionType.e_FunctionType_Catch;
            this.Emit({ type: 'save', teamID: shot.teamID, playerID: shot.playerID, otherID: DB(touch.player), detail: caught ? 'catch' : 'parry', distance: shot.distance, quality: shot.quality, header: shot.header });
          }
        } else if (shot.heading === 'on' || shot.heading === 'close') {
          this.Emit({ type: 'block', teamID: shot.teamID, playerID: shot.playerID, otherID: DB(touch.player), distance: shot.distance, quality: shot.quality });
        }
      } else if (touch.player.GetPlayerData().GetDatabaseID() !== shot.playerID) {
        // a teammate got to it first (deflection, rebound)
        this.pendingShot = null;
      }
    }

    // a header towards goal from the attacking third is an attempt too (the engine only counts struck shots)
    if (touch.functionType === e_FunctionType.e_FunctionType_Header && this.match.IsInPlay()) this.MaybeHeaderAttempt(touch);

    // possession changes and tackles
    if (!previous || previous.teamID !== touch.teamID) {
      const ball = this.match.GetBall().Predict(0).coords;
      const goalX = this.GoalX(touch.teamID);
      this.possession = { teamID: touch.teamID, since_ms: touch.time_ms, wonAtDistance: Math.hypot(ball[0] - goalX, ball[1]) };
      if (
        previous &&
        touch.time_ms - previous.time_ms < 1500 &&
        (touch.functionType === e_FunctionType.e_FunctionType_Interfere || touch.functionType === e_FunctionType.e_FunctionType_Sliding) &&
        this.match.IsInPlay() &&
        !this.match.IsInSetPiece()
      ) {
        this.Emit({
          type: 'tackle',
          teamID: touch.teamID,
          playerID: DB(touch.player),
          otherID: DB(previous.player),
          detail: touch.functionType === e_FunctionType.e_FunctionType_Sliding ? 'sliding' : 'standing',
        });
      }
    }
  }

  protected IsGoalkeeper(player: WPlayer): boolean {
    try {
      const role = player.GetFormationEntry?.().role;
      if (role !== undefined) return role === e_PlayerRole.e_PlayerRole_GK;
      return this.match.GetTeam(player.GetTeamID()).GetGoalie?.() === player;
    } catch {
      return false;
    }
  }

  /** x of the goal this team attacks */
  protected GoalX(teamID: number): number {
    return -this.match.GetTeam(teamID).GetSide() * pitchHalfW;
  }

  // ----- shots

  protected PollShots(): void {
    const md = this.match.GetMatchData();
    for (const teamID of [0, 1] as const) {
      const shots = md.GetShots(teamID);
      if (shots > this.shots[teamID]) this.OnShot(teamID, this.match.GetTeam(teamID).GetLastTouchPlayer(), false);
      this.shots[teamID] = shots;
    }
    if (this.pendingShot && this.Now() - this.pendingShot.time_ms > 4000) this.pendingShot = null;
  }

  protected MaybeHeaderAttempt(touch: Touch): void {
    const goalX = this.GoalX(touch.teamID);
    const pos = touch.player.GetPosition().coords;
    if (Math.abs(pos[0] - goalX) > 18 || Math.abs(pos[1]) > 14) return;
    const heading = this.PredictHeading(goalX);
    if (heading === 'on' || heading === 'close') this.OnShot(touch.teamID, touch.player, true, heading);
  }

  /** where the ball is heading, from its trajectory prediction */
  protected PredictHeading(goalX: number): 'on' | 'close' | 'off' | 'short' {
    const ball = this.match.GetBall();
    let prev = ball.Predict(0).coords;
    for (let ms = 20; ms < 3000; ms += 20) {
      const p = ball.Predict(ms).coords;
      if (Math.sign(p[0]) === Math.sign(goalX) && Math.abs(p[0]) > endLineX && Math.abs(prev[0]) <= endLineX) {
        const f = (endLineX - Math.abs(prev[0])) / Math.max(1e-6, Math.abs(p[0]) - Math.abs(prev[0]));
        const y = prev[1] + (p[1] - prev[1]) * f;
        const z = prev[2] + (p[2] - prev[2]) * f;
        const c = ClassifyGoalLineCrossing(y, z);
        return c === 'in' ? 'on' : c;
      }
      prev = p;
    }
    return 'short';
  }

  protected OnShot(teamID: 0 | 1, shooter: WPlayer | null, header: boolean, knownHeading?: 'on' | 'close' | 'off' | 'short'): void {
    const goalX = this.GoalX(teamID);
    const origin = (shooter ? shooter.GetPosition() : this.match.GetBall().Predict(0)).coords;
    const distance = Math.hypot(origin[0] - goalX, origin[1]);
    const heading = knownHeading ?? this.PredictHeading(goalX);
    const quality = ChanceQuality(distance, origin[1], heading);
    const shot: PendingShot = { teamID, playerID: DB(shooter), time_ms: this.Now(), distance, heading, quality, header };
    this.pendingShot = shot;
    this.lastShot = shot;
    this.Emit({ type: 'shot', teamID, playerID: shot.playerID, detail: heading, distance, quality, header });
  }

  // ----- woodwork

  /** play requests of the ball's goal post sound (no getter: read defensively) */
  protected GoalpostPokes(): number {
    const ball = this.match.GetBall() as unknown as { goalpostsound?: { playRequests?: number } };
    const n = ball.goalpostsound?.playRequests;
    return typeof n === 'number' ? n : -1;
  }

  protected PollWoodwork(): void {
    const now = this.Now();
    const pokes = this.GoalpostPokes();
    let hit = false;
    if (pokes >= 0 && this.woodworkCount >= 0) hit = pokes > this.woodworkCount;
    else if (pokes < 0) hit = this.WoodworkByGeometry();
    this.woodworkCount = pokes;
    if (hit && now - this.lastWoodwork_ms > 600 && this.match.IsInPlay()) {
      this.lastWoodwork_ms = now;
      const ball = this.match.GetBall().Predict(0).coords;
      const side = Math.sign(ball[0]);
      // the team attacking this goal
      const teamID: 0 | 1 = Math.sign(this.GoalX(0)) === side ? 0 : 1;
      this.woodwork = { time_ms: now, teamID, detail: ball[2] > goalHeight - 0.3 ? 'bar' : 'post' };
    }
    // reported a moment later, unless it went in off the woodwork
    if (this.woodwork && now - this.woodwork.time_ms >= 250) {
      const w = this.woodwork;
      this.woodwork = null;
      if (now - this.lastGoal_ms > 1000) {
        const shot = this.pendingShot && this.pendingShot.teamID === w.teamID ? this.pendingShot : null;
        if (shot) this.pendingShot = null;
        const shooter = shot?.playerID ?? DB(this.match.GetTeam(w.teamID).GetLastTouchPlayer());
        this.Emit({ type: 'woodwork', teamID: w.teamID, playerID: shooter, detail: w.detail, distance: shot?.distance, quality: shot?.quality ?? 0.7, header: shot?.header });
      }
    }
  }

  /** fallback without the sound counter: the ball changes direction right at a post or the bar */
  protected WoodworkByGeometry(): boolean {
    const ball = this.match.GetBall();
    const p = ball.Predict(0).coords;
    const v = ball.GetMovement().coords;
    const prev = this.prevBall;
    if (!prev) return false;
    const ax = Math.abs(p[0]);
    if (Math.abs(ax - pitchHalfW) > 0.6) return false;
    const nearPost = Math.abs(Math.abs(p[1]) - goalHalfWidth) < 0.45 && p[2] < goalHeight + 0.3;
    const nearBar = Math.abs(p[2] - goalHeight) < 0.45 && Math.abs(p[1]) < goalHalfWidth + 0.3;
    if (!nearPost && !nearBar) return false;
    // moving away from the goal now, towards it a step ago
    const towards = (p[0] - prev[0]) * Math.sign(p[0]) > 0;
    return !towards && v[0] * Math.sign(p[0]) < -1;
  }

  // ----- the ball crossing the end line

  protected PollBall(): void {
    const m = this.match;
    const p = m.GetBall().Predict(0).coords;
    const inPlay = m.IsInPlay() && !m.IsInSetPiece();
    const prev = this.prevBall;
    if (prev && this.prevInPlay && Math.abs(prev[0]) <= endLineX && Math.abs(p[0]) > endLineX) {
      const f = (endLineX - Math.abs(prev[0])) / Math.max(1e-6, Math.abs(p[0]) - Math.abs(prev[0]));
      const y = prev[1] + (p[1] - prev[1]) * f;
      const z = prev[2] + (p[2] - prev[2]) * f;
      this.OnEndLine(Math.sign(p[0]), y, z);
    }
    this.prevBall = [p[0], p[1], p[2]];
    this.prevInPlay = inPlay;
  }

  protected OnEndLine(side: number, y: number, z: number): void {
    const crossing = ClassifyGoalLineCrossing(y, z);
    if (crossing === 'in') return; // a goal (the event follows)
    const attackingTeam: 0 | 1 = Math.sign(this.GoalX(0)) === side ? 0 : 1;
    const detail = Math.abs(y) >= goalHalfWidth ? 'wide' : 'over';
    const shot = this.pendingShot;
    if (shot && shot.teamID === attackingTeam) {
      this.pendingShot = null;
      this.Emit({ type: crossing === 'close' ? 'nearmiss' : 'miss', teamID: attackingTeam, playerID: shot.playerID, detail, distance: shot.distance, quality: shot.quality, header: shot.header });
      return;
    }
    // an effort the engine did not count as a shot (a header, a deflection) flying just past
    const speed = Math.hypot(...this.match.GetBall().GetMovement().coords.slice(0, 3));
    if (!shot && crossing === 'close' && speed > 8) {
      const last = this.recentTouches[this.recentTouches.length - 1];
      if (last && last.teamID === attackingTeam && this.Now() - last.time_ms < 2500) {
        this.Emit({ type: 'nearmiss', teamID: attackingTeam, playerID: DB(last.player), detail, quality: 0.5, header: last.functionType === e_FunctionType.e_FunctionType_Header });
      }
    }
  }

  // ----- referee decisions

  protected PollReferee(): void {
    const m = this.match;
    const referee = m.GetReferee();
    const buffer = referee.GetBuffer();
    const foulType = referee.GetCurrentFoulType();
    const now = this.Now();

    if (buffer.active && buffer.stopTime !== this.lastStopTime) {
      this.lastStopTime = buffer.stopTime;
      this.OnStoppage(buffer, foulType, referee.GetCurrentFoulPlayer());
      if (this.foulSeen) this.foulSeen.reported = true;
    }

    // advantage: a foul is noted while play goes on
    if (foulType !== 0 && !buffer.active && m.IsInPlay()) {
      if (!this.foulSeen || this.foulSeen.offender !== referee.GetCurrentFoulPlayer()) {
        this.foulSeen = { type: foulType, time_ms: now, offender: referee.GetCurrentFoulPlayer(), reported: false };
      } else if (!this.foulSeen.reported && now - this.foulSeen.time_ms >= 800) {
        this.foulSeen.reported = true;
        const offender = this.foulSeen.offender;
        const teamID: 0 | 1 = offender && offender.GetTeamID() === 0 ? 1 : 0;
        this.Emit({ type: 'advantage', teamID, playerID: DB(offender) });
      }
    } else if (foulType === 0) {
      this.foulSeen = null;
    }
  }

  protected OnStoppage(buffer: WRefereeBuffer, foulType: number, offender: WPlayer | null): void {
    const teamID: 0 | 1 = buffer.teamID === 1 ? 1 : 0;
    const restart = buffer.restartPos.coords;
    switch (buffer.desiredSetPiece) {
      case e_SetPiece.e_SetPiece_Corner:
        this.Emit({ type: 'corner', teamID });
        break;
      case e_SetPiece.e_SetPiece_Penalty:
        this.pendingShot = null;
        this.Emit({ type: 'penalty', teamID, playerID: DB(offender), quality: foulType });
        break;
      case e_SetPiece.e_SetPiece_FreeKick:
        if (foulType !== 0) {
          const goalX = this.GoalX(teamID);
          const distance = Math.hypot(restart[0] - goalX, restart[1]);
          this.Emit({ type: 'foul', teamID, playerID: DB(offender), quality: foulType, detail: foulType >= 2 ? 'card' : undefined, dangerous: distance < 30, distance });
        } else {
          // a free kick without a foul: offside against the other team
          const flagged: 0 | 1 = teamID === 0 ? 1 : 0;
          this.pendingShot = null;
          this.Emit({ type: 'offside', teamID: flagged, playerID: DB(this.match.GetTeam(flagged).GetLastTouchPlayer()) });
        }
        break;
      default:
        break;
    }
  }

  // ----- attacks, danger, calm spells

  protected PollAttack(): void {
    const m = this.match;
    const now = this.Now();
    const ball = m.GetBall().Predict(0).coords;
    let raw = 0;
    let team: 0 | 1 = this.dangerTeam;
    if (m.IsInPlay() && !m.IsInSetPiece()) {
      const best = m.GetBestPossessionTeamID();
      if (best === 0 || best === 1) team = best;
      else if (this.possession) team = this.possession.teamID;
      const goalX = this.GoalX(team);
      const d = Math.hypot(ball[0] - goalX, ball[1]);
      raw = Math.pow(Math.min(1, Math.max(0, (45 - d) / 37)), 1.4);
      const dx = Math.abs(ball[0] - goalX);
      const box = dx < boxDepth && Math.abs(ball[1]) < boxHalfWidth;
      if (box) raw = Math.max(raw, 0.6);

      // controlled possession: the designated player is on the ball
      const carrier = m.GetDesignatedPossessionPlayer();
      const controlled = carrier !== null && carrier.GetTeamID() === team && dist2(carrier.GetPosition().coords, ball) < 2.5 * 2.5 && best === team;
      const finalThirdNow = dx < finalThird;
      if (controlled && finalThirdNow && !this.inFinalThird && now - this.lastAttack_ms[team] > 12000) {
        this.lastAttack_ms[team] = now;
        const p = this.possession;
        const counter = p !== null && p.teamID === team && now - p.since_ms < 7000 && p.wonAtDistance > 62;
        this.Emit({ type: 'attack', teamID: team, playerID: DB(carrier), detail: counter ? 'counter' : undefined });
      }
      if (controlled && box && !this.inBox && now - this.lastBoxEntry_ms > 8000 && (!this.lastShot || now - this.lastShot.time_ms > 2000)) {
        this.lastBoxEntry_ms = now;
        this.Emit({ type: 'boxentry', teamID: team, playerID: DB(carrier) });
      }
      this.inFinalThird = finalThirdNow && best === team;
      this.inBox = box && best === team;
    } else {
      // set pieces near goal keep the crowd on edge
      const buffer = m.GetReferee().GetBuffer();
      if (buffer.active || m.IsInSetPiece()) {
        team = buffer.teamID === 1 ? 1 : 0;
        if (buffer.desiredSetPiece === e_SetPiece.e_SetPiece_Penalty) raw = 0.9;
        else if (buffer.desiredSetPiece === e_SetPiece.e_SetPiece_Corner) raw = 0.5;
        else if (buffer.desiredSetPiece === e_SetPiece.e_SetPiece_FreeKick) {
          const r = buffer.restartPos.coords;
          raw = Math.hypot(r[0] - this.GoalX(team), r[1]) < 30 ? 0.45 : 0.1;
        }
      }
      this.inBox = false;
      this.inFinalThird = false;
    }
    if (team !== this.dangerTeam && raw > 0.2) {
      this.dangerTeam = team;
      this.danger = Math.min(this.danger, 0.3);
    }
    // rises in ~0.5 s, settles in ~2 s
    const k = raw > this.danger ? 1 - Math.exp(-10 / 500) : 1 - Math.exp(-10 / 2000);
    this.danger += (raw - this.danger) * k;

    if (this.danger > 0.45) this.lastBusy_ms = now;
    if (m.IsInPlay() && !m.IsInSetPiece() && now - this.lastBusy_ms > 15000 && now - this.lastCalm_ms > 25000) {
      this.lastCalm_ms = now;
      this.Emit({ type: 'calm', teamID: this.possession?.teamID ?? 0 });
    }
  }

  protected PollTime(): void {
    const m = this.match;
    if (m.GetMatchPhase() !== e_MatchPhase.e_MatchPhase_2ndHalf || !m.IsInPlay()) return;
    const time = m.GetMatchTime_ms();
    const minute = Math.floor(time / 60000);
    const start = this.scenarioStart ?? 0;
    for (const mark of [80, 85, 89]) {
      const key = String(mark);
      if (minute >= mark && minute < mark + 2 && !this.timechecks.has(key) && start < mark) {
        this.timechecks.add(key);
        this.Emit({ type: 'timecheck', teamID: 0, detail: key });
      }
    }
    if (time >= 90 * 60000 && !this.timechecks.has('stoppage')) {
      this.timechecks.add('stoppage');
      this.Emit({ type: 'timecheck', teamID: 0, detail: 'stoppage' });
    }
  }

  // ----- goals and cards (stats collector events)

  protected FlushEvents(): void {
    const events = this.pendingEvents;
    this.pendingEvents = [];
    for (const event of events) this.HandleEvent(event);
  }

  protected HandleEvent(event: MatchEvent): void {
    switch (event.type) {
      case 'goal':
      case 'owngoal':
        this.OnGoal(event);
        break;
      case 'yellow': {
        const id = event.playerDatabaseID;
        const count = id !== undefined ? (this.yellows.get(id) ?? 0) + 1 : 1;
        if (id !== undefined) this.yellows.set(id, count);
        if (count >= 2 && id !== undefined) {
          this.swallowRed.set(id, this.Now());
          this.Emit({ type: 'secondyellow', teamID: event.teamID, playerID: id, minute: event.minute });
        } else this.Emit({ type: 'yellow', teamID: event.teamID, playerID: id, minute: event.minute });
        break;
      }
      case 'red': {
        const id = event.playerDatabaseID;
        const swallowed = id !== undefined ? this.swallowRed.get(id) : undefined;
        if (swallowed !== undefined && this.Now() - swallowed < 2000) break;
        this.Emit({ type: 'red', teamID: event.teamID, playerID: id, minute: event.minute });
        break;
      }
      case 'fulltime':
        this.FullTime();
        break;
      default:
        // half time comes from the phase change (the same moment)
        break;
    }
  }

  protected OnGoal(event: MatchEvent): void {
    const team = event.teamID;
    const other = team === 0 ? 1 : 0;
    const md = this.match.GetMatchData();
    const after: [number, number] = [md.GetGoalCount(0), md.GetGoalCount(1)];
    // the score before this goal (several goals in one step are handled one by one)
    const before: [number, number] = [this.score[0], this.score[1]];
    if (before[team] >= after[team]) before[team] = after[team] - 1;
    const now: [number, number] = [before[0], before[1]];
    now[team] = before[team] + 1;
    this.score = now;
    this.lastGoal_ms = this.Now();

    const diffBefore = before[team] - before[other];
    const diffAfter = now[team] - now[other];
    const own = event.type === 'owngoal';
    let scorerGoals = 0;
    if (!own && event.playerDatabaseID !== undefined) {
      scorerGoals = (this.goalsByPlayer.get(event.playerDatabaseID) ?? 0) + 1;
      this.goalsByPlayer.set(event.playerDatabaseID, scorerGoals);
    }
    const shot = this.lastShot && this.Now() - this.lastShot.time_ms < 5000 && this.lastShot.teamID === team ? this.lastShot : null;
    const fromShooter = shot !== null && (own || shot.playerID === event.playerDatabaseID);
    const setPiece = this.lastSetPiece && this.Now() - this.lastSetPiece.taken_ms < 8000 && this.lastSetPiece.teamID === team ? this.lastSetPiece.type : null;
    const lastTouch = this.recentTouches[this.recentTouches.length - 1];
    const context: GoalContext = {
      before,
      scorerGoals,
      firstGoal: before[0] + before[1] === 0,
      equaliser: diffAfter === 0,
      goAhead: diffBefore === 0 && diffAfter > 0,
      extendsLead: diffBefore > 0,
      consolation: diffAfter < 0,
      comeback: (diffBefore < 0 && diffAfter > 0) || (this.maxDeficit[team] >= 2 && diffAfter >= 0),
      late: event.minute >= 85,
      setPiece:
        setPiece === e_SetPiece.e_SetPiece_Penalty
          ? 'penalty'
          : setPiece === e_SetPiece.e_SetPiece_Corner
            ? 'corner'
            : setPiece === e_SetPiece.e_SetPiece_FreeKick
              ? 'freekick'
              : undefined,
      longRange: fromShooter && !own && shot!.distance > longRange_m && setPiece !== e_SetPiece.e_SetPiece_Penalty,
      header: !own && lastTouch !== undefined && lastTouch.functionType === e_FunctionType.e_FunctionType_Header && DB(lastTouch.player) === event.playerDatabaseID,
      offWoodwork: this.Now() - this.lastWoodwork_ms < 1000,
      assistID: event.assistDatabaseID,
    };
    // deficits from here on
    for (const t of [0, 1] as const) this.maxDeficit[t] = Math.max(this.maxDeficit[t], now[t === 0 ? 1 : 0] - now[t]);
    this.pendingShot = null;
    this.woodwork = null;
    this.Emit({
      type: own ? 'owngoal' : 'goal',
      teamID: team,
      playerID: event.playerDatabaseID,
      otherID: event.assistDatabaseID,
      minute: event.minute,
      distance: fromShooter ? shot!.distance : undefined,
      quality: fromShooter ? shot!.quality : undefined,
      header: context.header,
      goal: context,
    });
  }
}

function dist2(a: readonly number[], b: readonly number[]): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

// ----- one watcher per match, shared by the add-ons

const shared = new WeakMap<object, { watcher: MatchWatcher; users: number }>();

/** the match's watcher (created on first use); release() when the add-on is disposed */
export function AcquireMatchWatcher(match: WatchedMatch): { watcher: MatchWatcher; release(): void } {
  let entry = shared.get(match);
  if (!entry) {
    entry = { watcher: new MatchWatcher(match), users: 0 };
    shared.set(match, entry);
  }
  entry.users++;
  let released = false;
  const e = entry;
  return {
    watcher: entry.watcher,
    release() {
      if (released) return;
      released = true;
      e.users--;
      if (e.users <= 0) shared.delete(match);
    },
  };
}
