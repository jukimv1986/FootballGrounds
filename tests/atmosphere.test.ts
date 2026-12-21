// Match atmosphere: moment detection (src/app/atmosphere/matchwatcher.ts) with a fake match and a
// real headless one, the crowd's reactions (crowddirector.ts) and the procedural crowd sounds
// (crowdsounds.ts, dsp.ts).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { installDiskFileSystem } from './helpers';
import { Database } from '../src/game/data/database';
import { MatchData } from '../src/game/data/matchdata';
import { e_FunctionType, e_MatchPhase, e_PlayerRole, e_SetPiece } from '../src/game/gamedefines';
import { GameLoop } from '../src/game/gameloop';
import { GameTask, e_GameTaskMessage } from '../src/game/gametask';
import { GetConfiguration, GetScene3D, ResetDebugPilons, SetConfiguration, SetDB, SetMenuTask } from '../src/game/globals';
import { MenuTask } from '../src/game/menu/menutask';
import { ResourceManagerPool } from '../src/engine/managers/resourcemanagerpool';
import { Properties } from '../src/engine/base/properties';
import { MatchStatsCollector } from '../src/app/matchstats';
import type { MatchEvent } from '../src/app/matchsession';
import {
  AcquireMatchWatcher,
  ChanceQuality,
  ClassifyGoalLineCrossing,
  MatchWatcher,
  type MatchMoment,
  type WatchedMatch,
  type WPlayer,
} from '../src/app/atmosphere/matchwatcher';
import { CrowdDirector } from '../src/app/atmosphere/crowddirector';
import type { CrowdOutput, PlayOptions } from '../src/app/atmosphere/crowdmixer';
import { StadiumImpulse } from '../src/app/atmosphere/crowdmixer';
import { CROWD_SOUND_KINDS, KIND_LOUDNESS, RenderCrowdSound, type CrowdSoundKind } from '../src/app/atmosphere/crowdsounds';
import { MakeLoop, MaxShortTermRms, Mulberry32, NormalizeLoudness, Peak } from '../src/app/atmosphere/dsp';
import { CommentaryCaptionsEnabled, CrowdReactionsEnabled, SpokenCommentaryEnabled, CommentaryVolume } from '../src/app/atmosphere/settings';

// ----- a fake match

class V {
  constructor(public coords: number[]) {}
}

class FakePlayer implements WPlayer {
  pos = [0, 0, 0];
  touch = 0;
  fn = e_FunctionType.e_FunctionType_Movement;
  constructor(
    public id: number,
    public team: 0 | 1,
    public role = e_PlayerRole.e_PlayerRole_CM,
  ) {}
  GetTeamID() {
    return this.team;
  }
  GetPlayerData() {
    return { GetDatabaseID: () => this.id };
  }
  GetPosition() {
    return new V(this.pos);
  }
  GetLastTouchTime_ms() {
    return this.touch;
  }
  GetCurrentFunctionType() {
    return this.fn;
  }
  GetFormationEntry() {
    return { role: this.role };
  }
}

class FakeTeam {
  last: FakePlayer | null = null;
  constructor(
    public side: number,
    public goalie: FakePlayer,
  ) {}
  GetSide() {
    return this.side;
  }
  GetLastTouchPlayer() {
    return this.last;
  }
  GetGoalie() {
    return this.goalie;
  }
}

class FakeBall {
  pos = [0, 0, 0.11];
  vel = [0, 0, 0];
  /** trajectory prediction (default: where the ball is) */
  predict: ((ms: number) => number[]) | null = null;
  goalpostsound = { playRequests: 0 };
  Predict(ms: number) {
    return new V(ms === 0 || !this.predict ? this.pos : this.predict(ms));
  }
  GetMovement() {
    return new V(this.vel);
  }
}

class FakeMatch implements WatchedMatch {
  time = 0;
  matchTime = 10 * 60000;
  phase = e_MatchPhase.e_MatchPhase_1stHalf;
  inPlay = true;
  setPiece = false;
  paused = false;
  goals: [number, number] = [0, 0];
  shots: [number, number] = [0, 0];
  ball = new FakeBall();
  keepers = [new FakePlayer(1, 0, e_PlayerRole.e_PlayerRole_GK), new FakePlayer(101, 1, e_PlayerRole.e_PlayerRole_GK)];
  // home attacks the goal at x = +55, away the goal at x = -55 (first half)
  teams = [new FakeTeam(-1, this.keepers[0]), new FakeTeam(1, this.keepers[1])];
  buffer = { active: false, desiredSetPiece: e_SetPiece.e_SetPiece_None, teamID: 0, stopTime: 0, restartPos: new V([0, 0, 0]) };
  foulType = 0;
  foulPlayer: FakePlayer | null = null;
  best = -1;
  carrier: FakePlayer | null = null;
  GetBall() {
    return this.ball;
  }
  GetTeam(id: number) {
    return this.teams[id];
  }
  GetReferee() {
    return { GetBuffer: () => this.buffer, GetCurrentFoulType: () => this.foulType, GetCurrentFoulPlayer: () => this.foulPlayer };
  }
  GetMatchData() {
    return { GetGoalCount: (id: number) => this.goals[id], GetShots: (id: number) => this.shots[id], GetScenario: () => null };
  }
  GetMatchPhase() {
    return this.phase;
  }
  IsInPlay() {
    return this.inPlay;
  }
  IsInSetPiece() {
    return this.setPiece;
  }
  GetPause() {
    return this.paused;
  }
  GetMatchTime_ms() {
    return this.matchTime;
  }
  GetActualTime_ms() {
    return this.time;
  }
  GetBestPossessionTeamID() {
    return this.best;
  }
  GetDesignatedPossessionPlayer() {
    return this.carrier;
  }
}

function setup(): { m: FakeMatch; w: MatchWatcher; moments: MatchMoment[]; step: (n?: number) => void } {
  const m = new FakeMatch();
  const w = new MatchWatcher(m);
  const moments: MatchMoment[] = [];
  w.Subscribe((mo) => moments.push(mo));
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      m.time += 10;
      m.matchTime += 10;
      w.Step();
    }
  };
  return { m, w, moments, step };
}

/** the home striker shoots from (x, y) with a straight trajectory towards (55.2, yEnd, zEnd) */
function shoot(m: FakeMatch, shooter: FakePlayer, from: [number, number], end: [number, number, number], flight_ms = 600): void {
  shooter.pos = [from[0], from[1], 0];
  shooter.touch = m.time;
  shooter.fn = e_FunctionType.e_FunctionType_Shot;
  m.teams[shooter.team].last = shooter;
  m.ball.pos = [from[0], from[1], 0.11];
  const dx = end[0] - from[0];
  m.ball.predict = (ms) => {
    const f = (ms / flight_ms) * 1.05;
    return [from[0] + dx * f, from[1] + (end[1] - from[1]) * f, 0.11 + (end[2] - 0.11) * f];
  };
  m.shots[shooter.team]++;
}

function types(moments: MatchMoment[]): string[] {
  return moments.map((mo) => mo.type + (mo.detail ? `/${mo.detail}` : ''));
}

describe('match watcher: geometry', () => {
  it('classifies where the ball crossed the goal line', () => {
    expect(ClassifyGoalLineCrossing(0, 1)).toBe('in');
    expect(ClassifyGoalLineCrossing(-3.5, 2.3)).toBe('in');
    expect(ClassifyGoalLineCrossing(4.6, 0.5)).toBe('close');
    expect(ClassifyGoalLineCrossing(1, 3.2)).toBe('close');
    expect(ClassifyGoalLineCrossing(8, 0.5)).toBe('off');
    expect(ClassifyGoalLineCrossing(0, 5)).toBe('off');
  });

  it('rates close, central, on-target chances higher', () => {
    expect(ChanceQuality(8, 0, 'on')).toBeGreaterThan(ChanceQuality(25, 0, 'on'));
    expect(ChanceQuality(12, 0, 'on')).toBeGreaterThan(ChanceQuality(12, 18, 'on'));
    expect(ChanceQuality(12, 0, 'on')).toBeGreaterThan(ChanceQuality(12, 0, 'off'));
    for (const q of [ChanceQuality(0, 0, 'on'), ChanceQuality(60, 30, 'off')]) {
      expect(q).toBeGreaterThanOrEqual(0);
      expect(q).toBeLessThanOrEqual(1);
    }
  });
});

describe('match watcher: chances', () => {
  it('detects a shot on target and the save', () => {
    const { m, moments, step } = setup();
    const striker = new FakePlayer(9, 0);
    shoot(m, striker, [43, 1], [55.3, 0.5, 1.2]);
    step();
    expect(types(moments)).toEqual(['shot/on']);
    expect(moments[0].playerID).toBe(9);
    expect(moments[0].distance).toBeCloseTo(Math.hypot(12, 1), 1);
    // the away keeper gets a hand to it
    step(30);
    m.keepers[1].touch = m.time;
    m.keepers[1].fn = e_FunctionType.e_FunctionType_Deflect;
    m.teams[1].last = m.keepers[1];
    step();
    expect(types(moments)).toEqual(['shot/on', 'save/parry']);
    expect(moments[1]).toMatchObject({ teamID: 0, playerID: 9, otherID: 101 });
  });

  it('tells a near miss from a wild one when the ball goes behind', () => {
    const { m, moments, step } = setup();
    const striker = new FakePlayer(9, 0);
    shoot(m, striker, [40, 2], [55.3, 4.6, 0.8]);
    step();
    expect(types(moments)).toEqual(['shot/close']);
    m.ball.pos = [55.1, 4.5, 0.8];
    step();
    m.ball.pos = [55.4, 4.6, 0.8];
    step();
    expect(types(moments)).toEqual(['shot/close', 'nearmiss/wide']);

    shoot(m, striker, [30, -10], [55.3, -14, 6]);
    step();
    m.ball.pos = [55.1, -13.9, 5.9];
    step();
    m.ball.pos = [55.4, -14, 6];
    step();
    expect(types(moments).slice(2)).toEqual(['shot/off', 'miss/wide']);
    expect(moments[3].distance).toBeGreaterThan(25);
  });

  it('reports the woodwork a moment later, or the goal that went in off it', () => {
    const { m, w, moments, step } = setup();
    const striker = new FakePlayer(9, 0);
    shoot(m, striker, [44, 0], [55.3, 3.7, 1]);
    step();
    m.ball.pos = [55, 3.7, 1];
    m.ball.goalpostsound.playRequests++;
    step(10);
    expect(types(moments)).toEqual(['shot/on']);
    step(20);
    expect(types(moments)).toEqual(['shot/on', 'woodwork/post']);
    expect(moments[1].playerID).toBe(9);

    // in off the bar: the goal, no woodwork
    shoot(m, striker, [44, 0], [55.3, 0, 2.45]);
    step();
    m.ball.pos = [55, 0, 2.45];
    m.ball.goalpostsound.playRequests++;
    step(5);
    m.goals[0] = 1;
    w.OnEvent({ type: 'goal', minute: 12, teamID: 0, playerDatabaseID: 9 });
    step(40);
    const goal = moments.find((mo) => mo.type === 'goal');
    expect(goal?.goal?.offWoodwork).toBe(true);
    expect(types(moments).filter((t) => t.startsWith('woodwork'))).toHaveLength(1);
  });
});

describe('match watcher: referee decisions', () => {
  it('reads fouls, free kicks in range, offside, corners and penalties from the referee buffer', () => {
    const { m, moments, step } = setup();
    const defender = new FakePlayer(105, 1);
    const stop = (setPiece: e_SetPiece, teamID: number, restart: number[], foulType: number, offender: FakePlayer | null) => {
      m.buffer = { active: true, desiredSetPiece: setPiece, teamID, stopTime: m.time, restartPos: new V(restart) };
      m.foulType = foulType;
      m.foulPlayer = offender;
      m.inPlay = false;
      step();
      m.buffer.active = false;
      m.foulType = 0;
      m.inPlay = true;
      step();
    };
    step();
    stop(e_SetPiece.e_SetPiece_FreeKick, 0, [33, 4, 0], 1, defender);
    stop(e_SetPiece.e_SetPiece_FreeKick, 0, [-10, 4, 0], 2, defender);
    stop(e_SetPiece.e_SetPiece_FreeKick, 1, [30, 0, 0], 0, null);
    stop(e_SetPiece.e_SetPiece_Corner, 0, [55, 36, 0], 0, null);
    stop(e_SetPiece.e_SetPiece_Penalty, 0, [44, 0, 0], 1, defender);
    stop(e_SetPiece.e_SetPiece_ThrowIn, 1, [0, 36, 0], 0, null);
    expect(types(moments)).toEqual(['foul', 'foul/card', 'offside', 'corner', 'penalty']);
    expect(moments[0]).toMatchObject({ teamID: 0, playerID: 105, dangerous: true });
    expect(moments[1].dangerous).toBe(false);
    // offside: against the team that did not get the free kick
    expect(moments[2].teamID).toBe(0);
    expect(moments[4]).toMatchObject({ teamID: 0, playerID: 105 });
  });

  it('notices advantage being played', () => {
    const { m, moments, step } = setup();
    const defender = new FakePlayer(105, 1);
    m.foulType = 1;
    m.foulPlayer = defender;
    step(50);
    expect(types(moments)).toEqual([]);
    step(40);
    expect(types(moments)).toEqual(['advantage']);
    expect(moments[0].teamID).toBe(0);
  });

  it('turns a second yellow into one moment', () => {
    const { w, moments, step } = setup();
    w.OnEvent({ type: 'yellow', minute: 20, teamID: 1, playerDatabaseID: 107 });
    step();
    w.OnEvent({ type: 'yellow', minute: 60, teamID: 1, playerDatabaseID: 107 });
    w.OnEvent({ type: 'red', minute: 60, teamID: 1, playerDatabaseID: 107 });
    step();
    w.OnEvent({ type: 'red', minute: 70, teamID: 0, playerDatabaseID: 4 });
    step();
    expect(types(moments)).toEqual(['yellow', 'secondyellow', 'red']);
    expect(moments.map((mo) => mo.playerID)).toEqual([107, 107, 4]);
  });
});

describe('match watcher: goals and phases', () => {
  function goal(m: FakeMatch, w: MatchWatcher, step: () => void, teamID: 0 | 1, player: number, minute: number, type: 'goal' | 'owngoal' = 'goal'): void {
    m.goals[teamID]++;
    m.matchTime = minute * 60000;
    w.OnEvent({ type, minute, teamID, playerDatabaseID: player });
    step();
  }

  it('puts every goal in context', () => {
    const { m, w, moments, step } = setup();
    goal(m, w, step, 1, 201, 10);
    goal(m, w, step, 1, 202, 20);
    goal(m, w, step, 0, 9, 50);
    goal(m, w, step, 0, 9, 70);
    goal(m, w, step, 0, 9, 88);
    goal(m, w, step, 1, 4, 90, 'owngoal');
    const goals = moments.filter((mo) => mo.goal).map((mo) => ({ type: mo.type, score: mo.score, ...mo.goal! }));
    expect(goals[0]).toMatchObject({ score: [0, 1], firstGoal: true, goAhead: true });
    expect(goals[1]).toMatchObject({ score: [0, 2], extendsLead: true, goAhead: false });
    expect(goals[2]).toMatchObject({ score: [1, 2], consolation: true, scorerGoals: 1 });
    expect(goals[3]).toMatchObject({ score: [2, 2], equaliser: true, comeback: true, scorerGoals: 2 });
    expect(goals[4]).toMatchObject({ score: [3, 2], goAhead: true, late: true, comeback: true, scorerGoals: 3 });
    expect(goals[5]).toMatchObject({ type: 'owngoal', score: [3, 3], equaliser: true, scorerGoals: 0 });
  });

  it('knows a penalty goal and a long-range strike', () => {
    const { m, w, moments, step } = setup();
    const striker = new FakePlayer(9, 0);
    // penalty taken
    m.buffer = { active: true, desiredSetPiece: e_SetPiece.e_SetPiece_Penalty, teamID: 0, stopTime: 5, restartPos: new V([44, 0, 0]) };
    m.setPiece = true;
    step();
    m.setPiece = false;
    m.buffer.active = false;
    shoot(m, striker, [44, 0], [55.3, 1, 0.5]);
    step(30);
    goal(m, w, step, 0, 9, 30);
    expect(moments.find((mo) => mo.type === 'goal')?.goal?.setPiece).toBe('penalty');
    // ten seconds later, from 30 m
    step(1000);
    shoot(m, striker, [26, 6], [55.3, 2, 2]);
    step(40);
    goal(m, w, step, 0, 9, 40);
    const second = moments.filter((mo) => mo.type === 'goal')[1];
    expect(second.goal).toMatchObject({ longRange: true, setPiece: undefined, scorerGoals: 2 });
  });

  it('follows kick-offs, half time and full time', () => {
    const { m, moments, step } = setup();
    m.phase = e_MatchPhase.e_MatchPhase_PreMatch;
    m.inPlay = false;
    m.buffer = { active: true, desiredSetPiece: e_SetPiece.e_SetPiece_KickOff, teamID: 0, stopTime: 0, restartPos: new V([0, 0, 0]) };
    step();
    m.phase = e_MatchPhase.e_MatchPhase_1stHalf;
    m.inPlay = true;
    m.setPiece = true;
    step();
    m.setPiece = false;
    step();
    m.phase = e_MatchPhase.e_MatchPhase_2ndHalf;
    m.inPlay = false;
    step();
    m.buffer.teamID = 1;
    m.inPlay = true;
    m.setPiece = true;
    step();
    m.setPiece = false;
    step();
    m.phase = e_MatchPhase.e_MatchPhase_1stExtraTime;
    m.inPlay = false;
    step(3);
    expect(types(moments)).toEqual(['kickoff/start', 'halftime', 'kickoff/second', 'fulltime']);
    expect(moments[2].teamID).toBe(1);
    expect(moments[3].minute).toBe(90);
  });

  it('processes each step and each event once, whoever calls it', () => {
    const { m, w, moments, step } = setup();
    const event: MatchEvent = { type: 'goal', minute: 5, teamID: 0, playerDatabaseID: 9 };
    m.goals[0] = 1;
    w.OnEvent(event);
    w.OnEvent(event);
    step();
    w.Step();
    w.Step();
    expect(types(moments)).toEqual(['goal']);
    // paused (replays, pause menu): nothing is read
    m.paused = true;
    w.OnEvent({ type: 'yellow', minute: 6, teamID: 1, playerDatabaseID: 102 });
    step(5);
    expect(types(moments)).toEqual(['goal']);
    m.paused = false;
    step();
    expect(types(moments)).toEqual(['goal', 'yellow']);
  });

  it('shares one watcher per match between the add-ons', () => {
    const m = new FakeMatch();
    const a = AcquireMatchWatcher(m);
    const b = AcquireMatchWatcher(m);
    expect(a.watcher).toBe(b.watcher);
    a.release();
    b.release();
    expect(AcquireMatchWatcher(m).watcher).not.toBe(a.watcher);
  });

  it('raises the danger level as an attack nears goal, and spots box entries', () => {
    const { m, w, moments, step } = setup();
    const winger = new FakePlayer(7, 0);
    m.best = 0;
    m.carrier = winger;
    m.teams[0].last = winger;
    winger.pos = [0, 0, 0];
    m.ball.pos = [0, 0, 0.11];
    step(100);
    const midfield = w.GetDanger().level;
    for (let x = 0; x <= 45; x += 0.5) {
      winger.pos = [x, 5, 0];
      m.ball.pos = [x + 0.5, 5, 0.11];
      step(2);
    }
    step(50);
    expect(w.GetDanger()).toMatchObject({ teamID: 0 });
    expect(w.GetDanger().level).toBeGreaterThan(0.5);
    expect(midfield).toBeLessThan(0.1);
    expect(types(moments)).toEqual(['attack', 'boxentry']);
  });
});

describe('match watcher: a real match', () => {
  let gameTask: GameTask | null = null;
  beforeAll(() => {
    installDiskFileSystem();
    SetDB(Database.LoadDefault());
  });
  afterEach(() => {
    if (gameTask) {
      gameTask.Exit();
      gameTask = null;
      GetScene3D().Exit();
      ResourceManagerPool.GetInstance().Purge();
      ResetDebugPilons();
    }
  });

  it('sees every shot and goal of a headless match, consistent with the match data', () => {
    const menuTask = new MenuTask();
    SetMenuTask(menuTask);
    const md = new MatchData(3, 6);
    // the last ten minutes, at the fastest clock (a match minute is 3 s)
    md.SetScenario({ homeGoals: 1, awayGoals: 1, startMinute: 80 });
    menuTask.SetMatchData(md);
    menuTask.SetControllerSetup([]);
    const previousDuration = GetConfiguration().Get('match_duration', '');
    GetConfiguration().Set('match_duration', 0);
    gameTask = new GameTask();
    gameTask.Action(e_GameTaskMessage.e_GameTaskMessage_StartMatch);
    const match = gameTask.GetMatch()!;
    // the woodwork detector reads the ball's goal post sound (no getter)
    expect((match.GetBall() as unknown as { goalpostsound: { playRequests: number } }).goalpostsound.playRequests).toBeTypeOf('number');
    const watcher = new MatchWatcher(match);
    const events: MatchEvent[] = [];
    const stats = new MatchStatsCollector(match, {
      onEvent: (e) => {
        events.push(e);
        watcher.OnEvent(e);
      },
    });
    const moments: MatchMoment[] = [];
    watcher.Subscribe((mo) => moments.push(mo));
    const loop = new GameLoop({
      task: gameTask,
      onStep: () => {
        stats.Step();
        watcher.Step();
      },
    });
    loop.ResetSequence();
    loop.RunHeadless(9000, { shouldStop: () => match.GetMatchPhase() >= e_MatchPhase.e_MatchPhase_1stExtraTime && !match.IsInPlay() });
    loop.RunHeadless(50);
    if (previousDuration) GetConfiguration().Set('match_duration', previousDuration);

    const struck = moments.filter((mo) => mo.type === 'shot' && !mo.header);
    expect(struck.length).toBe(md.GetShots(0) + md.GetShots(1));
    const goalEvents = events.filter((e) => e.type === 'goal' || e.type === 'owngoal');
    const goalMoments = moments.filter((mo) => mo.type === 'goal' || mo.type === 'owngoal');
    expect(goalMoments.length).toBe(goalEvents.length);
    expect(goalMoments.at(-1)?.score ?? [1, 1]).toEqual([md.GetGoalCount(0), md.GetGoalCount(1)]);
    expect(moments[0]).toMatchObject({ type: 'kickoff', detail: 'scenario', minute: 81 });
    expect(moments.filter((mo) => mo.type === 'fulltime')).toHaveLength(1);
    expect(moments.at(-1)?.type).toBe('fulltime');
    // every poll kept working
    expect([...(watcher as unknown as { disabled: Set<string> }).disabled]).toEqual([]);
    // moments are in time order with sane minutes
    for (let i = 1; i < moments.length; i++) expect(moments[i].time_ms).toBeGreaterThanOrEqual(moments[i - 1].time_ms);
    for (const mo of moments) expect(mo.minute).toBeGreaterThanOrEqual(80);
  });
});

// ----- the crowd

class FakeCrowd implements CrowdOutput {
  plays: { kind: CrowdSoundKind; options: PlayOptions }[] = [];
  tension = 0;
  chanting = false;
  chants = 0;
  hushes = 0;
  Play(kind: CrowdSoundKind, options: PlayOptions) {
    this.plays.push({ kind, options });
    return true;
  }
  SetTension(level: number) {
    this.tension = level;
  }
  StartChant() {
    this.chanting = true;
    this.chants++;
    return true;
  }
  StopChant() {
    this.chanting = false;
  }
  IsChanting() {
    return this.chanting;
  }
  Hush() {
    this.hushes++;
  }
  Kinds(): string[] {
    return this.plays.map((p) => p.kind + (p.options.distant ? ' (away end)' : ''));
  }
}

function moment(type: MatchMoment['type'], teamID: 0 | 1, time_ms: number, extra: Partial<MatchMoment> = {}): MatchMoment {
  return { type, teamID, time_ms, minute: Math.floor(time_ms / 3000) + 1, score: [0, 0], ...extra };
}

describe('crowd director', () => {
  it('roars for home goals and goes quiet for away goals', () => {
    const out = new FakeCrowd();
    const d = new CrowdDirector(out, { random: () => 0.5 });
    d.OnMoment(moment('goal', 0, 30000, { score: [1, 0] }));
    expect(out.Kinds()).toEqual(['roar', 'applause', 'cheer']);
    expect(out.plays[0].options.gain).toBeGreaterThanOrEqual(0.9);
    // the celebration chant a few seconds later
    d.Update(39500, { teamID: 1, level: 0 });
    expect(out.chants).toBe(1);

    const away = new FakeCrowd();
    const d2 = new CrowdDirector(away, { random: () => 0.5 });
    d2.OnMoment(moment('goal', 1, 30000, { score: [0, 1] }));
    expect(away.Kinds()).toEqual(['roar (away end)', 'groan']);
    expect(away.plays[0].options.gain).toBeLessThan(0.5);
    expect(away.hushes).toBe(1);
    // and no singing for a while
    d2.OnMoment(moment('calm', 0, 60000, { score: [0, 1] }));
    expect(away.chants).toBe(0);
  });

  it('oohs, groans, applauds and whistles from the home point of view', () => {
    const out = new FakeCrowd();
    const d = new CrowdDirector(out, { random: () => 0.5 });
    let t = 10000;
    const next = (type: MatchMoment['type'], teamID: 0 | 1, extra: Partial<MatchMoment> = {}) => {
      t += 10000;
      out.plays = [];
      d.OnMoment(moment(type, teamID, t, extra));
      return out.Kinds();
    };
    expect(next('nearmiss', 0, { quality: 0.8 })).toEqual(['ooh']);
    expect(next('woodwork', 0)).toEqual(['ooh', 'groan']);
    expect(next('miss', 0, { quality: 0.9 })).toEqual(['groan']);
    expect(out.plays[0].options.gain).toBeGreaterThan(0.8);
    expect(next('save', 1, { quality: 0.7 })).toEqual(['applause', 'cheer']);
    expect(next('save', 0, { quality: 0.7 })).toEqual(['ooh', 'applause']);
    expect(next('yellow', 0)).toEqual(['whistles', 'boo']);
    expect(next('yellow', 1)).toEqual(['cheer', 'applause']);
    expect(next('red', 0)).toEqual(['whistles', 'boo']);
    expect(next('penalty', 1)).toEqual(['whistles', 'boo']);
    expect(next('penalty', 0)).toEqual(['roar']);
    expect(next('foul', 0)).toEqual(['boo']);
    expect(next('foul', 1)).toEqual(['whistles']);
    expect(next('foul', 1, { detail: 'card' })).toEqual([]);
    expect(next('corner', 0)).toEqual(['cheer']);
    expect(next('corner', 1)).toEqual([]);
    expect(next('offside', 0)).toEqual(['groan']);
  });

  it('does not stack the same reaction, and big moments drown small ones', () => {
    const out = new FakeCrowd();
    const d = new CrowdDirector(out, { random: () => 0.5 });
    d.OnMoment(moment('tackle', 0, 10000));
    d.OnMoment(moment('tackle', 0, 10500));
    expect(out.Kinds()).toEqual(['cheer']);
    d.OnMoment(moment('goal', 0, 20000, { score: [1, 0] }));
    out.plays = [];
    d.OnMoment(moment('corner', 0, 22000, { score: [1, 0] }));
    expect(out.Kinds()).toEqual([]);
  });

  it('sings in calm spells, but not when losing badly, and stops for attacks', () => {
    const out = new FakeCrowd();
    const d = new CrowdDirector(out, { random: () => 0.5 });
    d.OnMoment(moment('calm', 0, 10000));
    expect(out.chants).toBe(0); // too early in the game
    d.OnMoment(moment('calm', 0, 40000));
    expect(out.chants).toBe(1);
    d.Update(41000, { teamID: 0, level: 0.8 });
    expect(out.chanting).toBe(false);
    expect(out.tension).toBeCloseTo(0.8);
    // an away attack makes the home end only half as tense
    d.Update(42000, { teamID: 1, level: 0.8 });
    expect(out.tension).toBeCloseTo(0.4);

    const losing = new FakeCrowd();
    const d2 = new CrowdDirector(losing, { random: () => 0.5 });
    d2.OnMoment(moment('calm', 0, 90000, { score: [0, 2] }));
    expect(losing.chants).toBe(0);
  });

  it('applauds at half time and full time, and whistles a home defeat', () => {
    const win = new FakeCrowd();
    new CrowdDirector(win).OnMoment(moment('fulltime', 0, 300000, { score: [2, 1] }));
    expect(win.Kinds()).toEqual(['roar', 'applause']);
    const loss = new FakeCrowd();
    new CrowdDirector(loss).OnMoment(moment('fulltime', 0, 300000, { score: [0, 1] }));
    expect(loss.Kinds()).toEqual(['whistles', 'boo', 'roar (away end)', 'applause']);
    const ht = new FakeCrowd();
    new CrowdDirector(ht).OnMoment(moment('halftime', 0, 150000, { score: [1, 1] }));
    expect(ht.Kinds()).toEqual(['applause']);
  });
});

// ----- the sounds

describe('procedural crowd sounds', () => {
  it('renders every kind: finite, never clipping, at its loudness, with sensible lengths', () => {
    const lengths: Record<CrowdSoundKind, [number, number]> = {
      roar: [6, 7],
      cheer: [1.3, 2],
      ooh: [2, 3],
      groan: [1.6, 2.5],
      applause: [4.5, 6],
      whistles: [2.2, 3],
      boo: [2.5, 3.1],
      chant: [8, 11],
      tension: [7.9, 8.1],
    };
    for (const kind of CROWD_SOUND_KINDS) {
      const s = RenderCrowdSound(kind, 0, 3);
      const seconds = s.channels[0].length / s.sampleRate;
      expect(seconds, kind).toBeGreaterThanOrEqual(lengths[kind][0]);
      expect(seconds, kind).toBeLessThanOrEqual(lengths[kind][1]);
      for (const ch of s.channels) for (let i = 0; i < ch.length; i += 7) expect(Number.isFinite(ch[i])).toBe(true);
      expect(Peak(s.channels), kind).toBeLessThanOrEqual(0.951);
      const loud = MaxShortTermRms(s.channels, s.sampleRate);
      expect(loud, kind).toBeGreaterThan(KIND_LOUDNESS[kind] * 0.7);
      expect(loud, kind).toBeLessThanOrEqual(KIND_LOUDNESS[kind] * 1.02);
      expect(s.loop).toBe(kind === 'tension');
      if (!s.loop) {
        // faded edges: no click when a reaction starts or ends
        for (const ch of s.channels) {
          expect(Math.abs(ch[0])).toBeLessThan(0.01);
          expect(Math.abs(ch[ch.length - 1])).toBeLessThan(0.01);
        }
      }
    }
  });

  it('is deterministic per seed and different per variant', () => {
    const a = RenderCrowdSound('ooh', 0, 5).channels[0];
    const b = RenderCrowdSound('ooh', 0, 5).channels[0];
    const c = RenderCrowdSound('ooh', 1, 5).channels[0];
    expect(a).toEqual(b);
    expect(a.length === c.length && a.every((v, i) => v === c[i])).toBe(false);
  });

  it('loops seamlessly', () => {
    const rng = Mulberry32(1);
    const raw = new Float32Array(2000);
    for (let i = 0; i < raw.length; i++) raw[i] = Math.sin(i * 0.05) + (rng() - 0.5) * 0.1;
    const loop = MakeLoop(raw, 400);
    expect(loop.length).toBe(1600);
    // the end runs into the start like neighbouring samples do
    expect(Math.abs(loop[loop.length - 1] - loop[0])).toBeLessThan(0.2);
    const tension = RenderCrowdSound('tension', 0, 2).channels[0];
    expect(Math.abs(tension[tension.length - 1] - tension[0])).toBeLessThan(0.15);
  });

  it('normalizes loudness under a peak ceiling', () => {
    const x = new Float32Array(24000);
    for (let i = 0; i < x.length; i++) x[i] = Math.sin(i * 0.1) * (i === 100 ? 5 : 0.5);
    NormalizeLoudness([x], 24000, 0.3, 0.9);
    expect(Peak([x])).toBeLessThanOrEqual(0.9);
  });

  it('builds a stadium impulse response with unit energy in both channels', () => {
    const ir = StadiumImpulse(48000, 3);
    expect(ir).toHaveLength(2);
    expect(ir[0].length).toBe(72000);
    for (const ch of ir) {
      let e = 0;
      for (const v of ch) e += v * v;
      expect(e).toBeCloseTo(1, 3);
      // decays: the last quarter holds little energy
      let tail = 0;
      for (let i = Math.floor(ch.length * 0.75); i < ch.length; i++) tail += ch[i] * ch[i];
      expect(tail).toBeLessThan(0.02);
    }
  });
});

describe('atmosphere settings', () => {
  it('defaults to crowd and captions on, speech off', () => {
    const saved = GetConfiguration();
    SetConfiguration(new Properties());
    try {
      expect(CrowdReactionsEnabled()).toBe(true);
      expect(CommentaryCaptionsEnabled()).toBe(true);
      expect(SpokenCommentaryEnabled()).toBe(false);
      expect(CommentaryVolume()).toBeCloseTo(0.8);
      GetConfiguration().SetBool('commentary_speech', true);
      GetConfiguration().SetBool('atmosphere_crowd_reactions', false);
      expect(SpokenCommentaryEnabled()).toBe(true);
      expect(CrowdReactionsEnabled()).toBe(false);
    } finally {
      SetConfiguration(saved);
    }
  });
});
