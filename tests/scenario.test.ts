// Scenario starts (daily challenge): a match that kicks off at a given minute and score. Runs the
// real ported match headless in Node (no rendering), so these tests are CPU bound (~5 s per match).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { installDiskFileSystem } from './helpers';
import { Database } from '../src/game/data/database';
import { MatchData, NormalizeMatchScenario } from '../src/game/data/matchdata';
import { e_MatchPhase } from '../src/game/gamedefines';
import { GameLoop } from '../src/game/gameloop';
import { GameTask, e_GameTaskMessage } from '../src/game/gametask';
import { GetScene3D, ResetDebugPilons, SetDB, SetMenuTask } from '../src/game/globals';
import { MenuTask } from '../src/game/menu/menutask';
import { FormatMatchClock, type Match } from '../src/game/onthepitch/match';
import { ResourceManagerPool } from '../src/engine/managers/resourcemanagerpool';
import { SimulateMatch } from '../src/app/matchsessionrunner';
import type { MatchScenario } from '../src/app/matchsession';

let menuTask: MenuTask;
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
    menuTask.GetWindowManager().Clear();
    menuTask.SetMatchData(null);
    ResourceManagerPool.GetInstance().Purge();
    ResetDebugPilons();
  }
});

/** creates the match like the session runner does (no human controllers) */
function startMatch(scenario: MatchScenario | null): { match: Match; loop: GameLoop } {
  menuTask = new MenuTask();
  SetMenuTask(menuTask);
  const matchData = new MatchData(1, 2);
  matchData.SetScenario(scenario);
  menuTask.SetMatchData(matchData);
  menuTask.SetControllerSetup([]);
  gameTask = new GameTask();
  gameTask.Action(e_GameTaskMessage.e_GameTaskMessage_StartMatch);
  const loop = new GameLoop({ task: gameTask });
  loop.ResetSequence();
  return { match: gameTask.GetMatch()!, loop };
}

/** what the in-match scoreboard shows (its DOM is inert in Node; read the state it renders) */
function scoreboardOf(match: Match): { time: string; goals: [number, number] } {
  const sb = (match as unknown as { scoreboard: { timeStr: string; goalCount: [number, number] } }).scoreboard;
  return { time: sb.timeStr, goals: [...sb.goalCount] as [number, number] };
}

describe('match scenarios', () => {
  it('formats the clock like the original scoreboard', () => {
    expect(FormatMatchClock(0)).toBe('00:00');
    expect(FormatMatchClock(65_000)).toBe('01:05');
    expect(FormatMatchClock(80 * 60000)).toBe('80:00');
    expect(FormatMatchClock(93 * 60000 + 7_500)).toBe('93:07');
  });

  it('normalizes scenario values', () => {
    expect(NormalizeMatchScenario({ homeGoals: -1, awayGoals: 2.7, startMinute: 120 })).toEqual({ homeGoals: 0, awayGoals: 2, startMinute: 89 });
    expect(NormalizeMatchScenario({ homeGoals: 1, awayGoals: 0, startMinute: 80, kickOffTeamID: 1 })).toEqual({ homeGoals: 1, awayGoals: 0, startMinute: 80, kickOffTeamID: 1 });
    const md = new MatchData(1, 2);
    md.SetScenario({ homeGoals: 2, awayGoals: 3, startMinute: 85 });
    expect([md.GetGoalCount(0), md.GetGoalCount(1)]).toEqual([2, 3]);
    md.SetScenario(null);
    expect([md.GetGoalCount(0), md.GetGoalCount(1), md.GetScenario()]).toEqual([0, 0, null]);
  });

  it('kicks off a normal match at 0:00 in the first half (unchanged without a scenario)', () => {
    const { match, loop } = startMatch(null);
    expect(match.GetMatchPhase()).toBe(e_MatchPhase.e_MatchPhase_PreMatch);
    expect(match.GetMatchTime_ms()).toBe(0);
    expect(scoreboardOf(match).goals).toEqual([0, 0]);
    expect(match.GetReferee().GetBuffer().teamID).toBe(0);
    loop.RunHeadless(20);
    expect(match.GetMatchPhase()).toBe(e_MatchPhase.e_MatchPhase_1stHalf);
    expect(match.GetMatchTime_ms()).toBe(0);
  });

  it('starts at the scenario minute and score, shown on the scoreboard from the first frame', () => {
    const { match, loop } = startMatch({ homeGoals: 0, awayGoals: 1, startMinute: 80, kickOffTeamID: 0 });
    // before the first game step
    expect(match.GetMatchTime_ms()).toBe(80 * 60000);
    expect([match.GetScore(0), match.GetScore(1)]).toEqual([0, 1]);
    expect(scoreboardOf(match)).toEqual({ time: '80:00', goals: [0, 1] });
    expect(match.GetReferee().GetBuffer().teamID).toBe(0);

    // the kick-off is prepared on the first step: straight into the second half at 80'
    loop.RunHeadless(20, { put: true });
    expect(match.GetMatchPhase()).toBe(e_MatchPhase.e_MatchPhase_2ndHalf);
    expect(match.GetMatchTime_ms()).toBe(80 * 60000);
    expect(scoreboardOf(match)).toEqual({ time: '80:00', goals: [0, 1] });
    // second half: the home side attacks to the left
    expect(match.GetTeam(0).GetSide()).toBe(1);

    // the clock runs once the kick-off is taken (2 s after it is prepared)
    loop.RunHeadless(600, { put: true });
    expect(match.GetMatchTime_ms()).toBeGreaterThan(80 * 60000);
    expect(scoreboardOf(match).time).toMatch(/^8\d:\d\d$/);
  });

  it('gives the kick-off to the scenario team', () => {
    const { match } = startMatch({ homeGoals: 1, awayGoals: 1, startMinute: 85, kickOffTeamID: 1 });
    expect(match.GetReferee().GetBuffer().teamID).toBe(1);
  });

  it('plays a scenario to full time at 90 minutes', async () => {
    SetMenuTask(new MenuTask());
    // duration 0: one match minute = 3 s, so 88' .. 90' takes ~6 s of play (+ kick-off, stoppage)
    const result = await SimulateMatch({ homeTeamDatabaseID: 3, awayTeamDatabaseID: 6, sides: [], matchDuration: 0, scenario: { homeGoals: 2, awayGoals: 1, startMinute: 88 } }, 60_000);
    expect(result.abandoned).toBe(false);
    expect(result.homeGoals).toBeGreaterThanOrEqual(2);
    expect(result.awayGoals).toBeGreaterThanOrEqual(1);
    expect(result.events.some((e) => e.type === 'halftime')).toBe(false);
    const fulltime = result.events.find((e) => e.type === 'fulltime');
    expect(fulltime?.minute).toBeGreaterThanOrEqual(90);
    // only goals scored after the start minute are events; the result adds them to the scenario score
    const goals = result.events.filter((e) => e.type === 'goal' || e.type === 'owngoal');
    for (const g of goals) expect(g.minute).toBeGreaterThan(88);
    expect(result.homeGoals + result.awayGoals).toBe(3 + goals.length);
  });
});
