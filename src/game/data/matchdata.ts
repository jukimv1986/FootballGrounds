// Based on GameplayFootball src/data/matchdata.{hpp,cpp}. Original: written by bastiaan konings schuiling 2008 - 2015 (public domain / Apache-2.0).

import { TeamData } from './teamdata';

/**
 * NEW: a match that starts from a scenario instead of a 0-0 kick-off (daily challenge): the score
 * and the match clock when play starts. Not in the original game.
 */
export interface MatchScenario {
  /** goals already scored by the home (team 0) and away (team 1) side */
  homeGoals: number;
  awayGoals: number;
  /** match minute the clock starts at (0 .. 89); from 45 the match starts in the second half */
  startMinute: number;
  /** team that takes the kick-off (0 = home, 1 = away; default 0, like the original) */
  kickOffTeamID?: 0 | 1;
}

/** NEW: a scenario with its values made safe (whole goals >= 0, minute 0 .. 89) */
export function NormalizeMatchScenario(scenario: MatchScenario): MatchScenario {
  const goals = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(99, Math.floor(n))) : 0);
  const minute = Number.isFinite(scenario.startMinute) ? Math.max(0, Math.min(89, Math.floor(scenario.startMinute))) : 0;
  const normalized: MatchScenario = { homeGoals: goals(scenario.homeGoals), awayGoals: goals(scenario.awayGoals), startMinute: minute };
  if (scenario.kickOffTeamID === 0 || scenario.kickOffTeamID === 1) normalized.kickOffTeamID = scenario.kickOffTeamID;
  return normalized;
}

export class MatchData {
  protected teamData: [TeamData, TeamData];

  protected goalCount: [number, number] = [0, 0];

  protected possessionTime_ms: [number, number] = [0, 0];
  /** -600 to 600 for possession of team 1 / 2 respectively */
  protected possession60seconds = 0.0;
  protected shots: [number, number] = [0, 0];

  /** NEW: the scenario the match starts from (null: a normal kick-off) */
  protected scenario: MatchScenario | null = null;

  constructor(team1DatabaseID: number, team2DatabaseID: number) {
    this.teamData = [new TeamData(team1DatabaseID), new TeamData(team2DatabaseID)];

    this.goalCount[0] = 0;
    this.goalCount[1] = 0;

    this.possessionTime_ms[0] = 0;
    this.possessionTime_ms[1] = 0;

    this.shots[0] = 0;
    this.shots[1] = 0;

    this.possession60seconds = 0.0;
  }

  GetTeamData(id: number): TeamData {
    return this.teamData[id];
  }

  GetGoalCount(id: number): number {
    return this.goalCount[id];
  }

  SetGoalCount(id: number, amount: number): void {
    this.goalCount[id] = amount;
  }

  AddPossessionTime_10ms(teamID: number): void {
    this.possessionTime_ms[teamID] += 10;
    if (teamID === 0) this.possession60seconds = Math.max(this.possession60seconds - 0.01, -60.0);
    else if (teamID === 1) this.possession60seconds = Math.min(this.possession60seconds + 0.01, 60.0);
  }

  GetPossessionTime_ms(teamID: number): number {
    return this.possessionTime_ms[teamID];
  }

  /** REMEMBER THESE ARE IRL INGAME SECONDS (because, I guess the tactics should be based on irl possession time instead of gametime? not sure yet, think about this) */
  GetPossessionFactor_60seconds(): number {
    return (this.possession60seconds / 60.0) * 0.5 + 0.5;
  }

  AddShot(teamID: number): void {
    this.shots[teamID] += 1;
  }

  GetShots(teamID: number): number {
    return this.shots[teamID];
  }

  /** NEW: start the match from a scenario (call before the Match is created); sets the score */
  SetScenario(scenario: MatchScenario | null): void {
    this.scenario = scenario ? NormalizeMatchScenario(scenario) : null;
    this.goalCount[0] = this.scenario ? this.scenario.homeGoals : 0;
    this.goalCount[1] = this.scenario ? this.scenario.awayGoals : 0;
  }

  /** NEW: the scenario the match starts from, or null */
  GetScenario(): MatchScenario | null {
    return this.scenario;
  }
}
