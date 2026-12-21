// Daily challenge logic (src/ui/screens/daily.ts): numbering, the seeded scenario generator,
// result evaluation, the share text and the streak bookkeeping. Pure functions, no DOM.

import { beforeAll, describe, expect, it } from 'vitest';
import { installDiskFileSystem } from './helpers';
import { Database } from '../src/game/data/database';
import { SetDB } from '../src/game/globals';
import type { MatchEvent } from '../src/app/matchsession';
import {
  DAILY_STORAGE_KEY,
  buildShareText,
  computeDailyStats,
  dailyDateKey,
  dailyMatchDuration,
  dailyNumber,
  dailyTeamIDs,
  dailyTemplateSequence,
  describeGoal,
  describeSituation,
  emptyDailyStore,
  estimatedRealMinutes,
  evaluateDailyAttempt,
  formatCountdown,
  formatShortCountdown,
  generateDailyScenario,
  goalMet,
  isOfficialAttempt,
  loadDailyStore,
  markOfficialStarted,
  clearOfficialStart,
  msUntilNextDaily,
  previousDateKey,
  realSecondsPerMatchMinute,
  recordDailyAttempt,
  saveDailyStore,
  settlePendingAttempts,
  startingScore,
  timelineCells,
  timelineEmoji,
  utcDateKey,
  type DailyAttempt,
  type DailyScenario,
  type KeyValueStore,
} from '../src/ui/screens/daily';

const CLUBS = [1, 2, 3, 4, 5, 6, 7, 8];

function memoryStorage(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

function days(from: string, count: number): string[] {
  const out: string[] = [];
  for (let n = dailyNumber(from); out.length < count; n++) out.push(dailyDateKey(n));
  return out;
}

/** a hand-made scenario: you are home, 0-1 down at 80', win it */
function comeback(): DailyScenario {
  return {
    number: 1, date: '2026-12-20', templateId: 'comeback', title: 'The comeback', level: 'Very hard', homeTeamID: 2, awayTeamID: 6, userSide: -1,
    startMinute: 80, minutes: 10, homeGoals: 0, awayGoals: 1, goal: 'win', matchDuration: 1, difficulty: 0.42, kickOffTeamID: 0,
  };
}

function goal(minute: number, teamID: 0 | 1, type: 'goal' | 'owngoal' = 'goal'): MatchEvent {
  return { type, minute, teamID };
}

describe('daily challenge: dates', () => {
  it('numbers the challenges from the launch day in UTC', () => {
    expect(dailyNumber('2026-12-20')).toBe(1);
    expect(dailyNumber('2026-12-21')).toBe(2);
    expect(dailyNumber('2027-01-01')).toBe(13);
    expect(dailyNumber('2026-12-01')).toBe(1); // before launch: #1
    expect(dailyDateKey(1)).toBe('2026-12-20');
    expect(dailyDateKey(13)).toBe('2027-01-01');
    expect(previousDateKey('2027-03-01')).toBe('2027-02-28');
    // the UTC date decides, not the local one
    expect(utcDateKey(new Date('2026-12-20T23:59:59Z'))).toBe('2026-12-20');
    expect(utcDateKey(new Date('2026-12-21T00:00:00Z'))).toBe('2026-12-21');
  });

  it('counts down to the next UTC midnight', () => {
    expect(msUntilNextDaily(new Date('2026-12-20T23:00:00Z'))).toBe(3_600_000);
    expect(formatCountdown(5 * 3_600_000 + 3 * 60_000 + 9_000)).toBe('05:03:09');
    expect(formatShortCountdown(5 * 3_600_000 + 3 * 60_000 + 9_000)).toBe('5h 04m');
    expect(formatShortCountdown(42 * 60_000)).toBe('42m');
  });
});

describe('daily challenge: scenarios', () => {
  it('gives everyone the same scenario for a date', () => {
    const a = generateDailyScenario('2026-12-20', CLUBS);
    const b = generateDailyScenario('2026-12-20', [...CLUBS].reverse());
    expect(a).toEqual(b);
    expect(a.number).toBe(1);
    expect(a.date).toBe('2026-12-20');
    expect(generateDailyScenario('2026-12-21', CLUBS)).not.toEqual(a);
  });

  it('keeps every scenario fair and short for two years of challenges', () => {
    const seen = new Set<string>();
    for (const date of days('2026-12-20', 730)) {
      const s = generateDailyScenario(date, CLUBS);
      seen.add(s.templateId);
      expect(s.homeTeamID).not.toBe(s.awayTeamID);
      expect(CLUBS).toContain(s.homeTeamID);
      expect(CLUBS).toContain(s.awayTeamID);
      expect(s.minutes).toBeGreaterThanOrEqual(5);
      expect(s.minutes).toBeLessThanOrEqual(12);
      expect(s.startMinute + s.minutes).toBe(90);
      expect(s.matchDuration).toBeGreaterThan(0);
      expect(s.matchDuration).toBeLessThanOrEqual(1);
      expect(s.difficulty).toBeGreaterThan(0.3);
      expect(s.difficulty).toBeLessThan(0.7);
      // 2 .. 4 real minutes
      const est = estimatedRealMinutes(s);
      expect(est).toBeGreaterThan(1.5);
      expect(est).toBeLessThan(4.2);
      // the goal is not met before a ball is kicked, except "hold on" style goals that are met already
      const [my, their] = startingScore(s);
      expect(goalMet(s, my, their)).toBe(s.goal === 'cleansheet' || (s.goal === 'win' && my > their));
      // never more than two goals to find
      expect(their - my).toBeLessThanOrEqual(2);
      // the side behind kicks off (you, when level)
      const userTeam = s.userSide === -1 ? 0 : 1;
      expect(s.kickOffTeamID).toBe(my > their ? 1 - userTeam : userTeam);
      expect(describeSituation(s)).toMatch(/^\d–\d( down| up)? at \d\d'$/);
      expect(describeGoal(s).length).toBeGreaterThan(10);
    }
    expect(seen.size).toBe(8);
  });

  it('never repeats a scenario type two days running', () => {
    const seq = dailyTemplateSequence(1, 730);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
    // weighted variety: every type shows up within the first 14 days
    expect(new Set(seq.slice(0, 14)).size).toBe(8);
  });

  it('picks a slow clock so the open play takes about 2.5 minutes', () => {
    expect(dailyMatchDuration(10)).toBe(1);
    expect(dailyMatchDuration(12)).toBeCloseTo(0.79, 2);
    expect(realSecondsPerMatchMinute(1)).toBe(15);
    expect(12 * realSecondsPerMatchMinute(dailyMatchDuration(12))).toBeLessThanOrEqual(151);
  });

  it('uses the database clubs', () => {
    installDiskFileSystem();
    SetDB(Database.LoadDefault());
    expect(dailyTeamIDs()).toEqual(CLUBS);
  });
});

describe('daily challenge: results', () => {
  beforeAll(() => {
    installDiskFileSystem();
    SetDB(Database.LoadDefault());
  });

  it('evaluates the goal from your side, counting own goals for the team that benefits', () => {
    const s = comeback();
    const won = evaluateDailyAttempt(s, { homeGoals: 2, awayGoals: 1, abandoned: false, events: [goal(83, 0), goal(89, 1, 'owngoal')] }, 1);
    expect(won).toEqual({ my: 2, their: 1, success: true, abandoned: false, goals: [{ minute: 83, mine: true }, { minute: 89, mine: true }], at: 1 });
    expect(evaluateDailyAttempt(s, { homeGoals: 1, awayGoals: 1, abandoned: false, events: [goal(85, 0)] }).success).toBe(false);
    // quitting never counts, whatever the score
    expect(evaluateDailyAttempt(s, { homeGoals: 3, awayGoals: 1, abandoned: true, events: [] }).success).toBe(false);

    // you play away: the away goals are yours
    const away: DailyScenario = { ...comeback(), userSide: 1, homeGoals: 1, awayGoals: 0 };
    const a = evaluateDailyAttempt(away, { homeGoals: 1, awayGoals: 2, abandoned: false, events: [goal(82, 1), goal(88, 1)] });
    expect([a.my, a.their, a.success]).toEqual([2, 1, true]);
    expect(a.goals.every((g) => g.mine)).toBe(true);
  });

  it('knows every goal type', () => {
    const base = comeback();
    expect(goalMet({ ...base, goal: 'draw' }, 1, 1)).toBe(true);
    expect(goalMet({ ...base, goal: 'draw' }, 0, 1)).toBe(false);
    const lead: DailyScenario = { ...base, homeGoals: 1, awayGoals: 0 };
    expect(goalMet({ ...lead, goal: 'cleansheet' }, 3, 0)).toBe(true);
    expect(goalMet({ ...lead, goal: 'cleansheet' }, 3, 1)).toBe(false);
    expect(goalMet({ ...lead, goal: 'winby2' }, 2, 0)).toBe(true);
    expect(goalMet({ ...lead, goal: 'winby2' }, 3, 2)).toBe(false);
  });

  it('draws a minute-by-minute goal grid with a stoppage-time cell', () => {
    const s = comeback();
    const cells = timelineCells(s, [{ minute: 81, mine: true }, { minute: 85, mine: false }, { minute: 85, mine: true }, { minute: 93, mine: true }]);
    expect(cells).toHaveLength(11);
    expect(cells[0]).toBe('for');
    expect(cells[4]).toBe('both');
    expect(cells[10]).toBe('for');
    expect(timelineEmoji(s, [{ minute: 83, mine: true }, { minute: 88, mine: false }])).toBe('⬛⬛🟩⬛⬛⬛⬛🟥⬛⬛⬛');
  });

  it('builds the share text', () => {
    const s = comeback();
    const a: DailyAttempt = { my: 2, their: 1, success: true, abandoned: false, goals: [{ minute: 83, mine: true }, { minute: 90, mine: true }], at: 0 };
    expect(buildShareText(s, a, { streak: 3 })).toBe(["Football Career Daily #1 ⚽", "0–1 down at 80' · Win it", 'Won 2–1 ✅', '⬛⬛🟩⬛⬛⬛⬛⬛⬛🟩⬛', 'Streak 3 🔥'].join('\n'));
    const lost: DailyAttempt = { my: 0, their: 2, success: false, abandoned: false, goals: [{ minute: 86, mine: false }], at: 0 };
    expect(buildShareText(s, lost, { streak: 0 })).toBe(["Football Career Daily #1 ⚽", "0–1 down at 80' · Win it", 'Lost 0–2 ❌', '⬛⬛⬛⬛⬛🟥⬛⬛⬛⬛⬛'].join('\n'));
    expect(buildShareText(s, a, { practice: true, streak: 3 }).split('\n')[0]).toBe('Football Career Daily #1 ⚽ (practice)');
    expect(buildShareText(s, { ...lost, abandoned: true }).split('\n')[2]).toBe('Left early ❌');
  });
});

describe('daily challenge: storage and streaks', () => {
  const attempt = (success: boolean): DailyAttempt => ({ my: success ? 2 : 0, their: 1, success, abandoned: false, goals: [], at: 0 });
  const scenarioOn = (date: string) => generateDailyScenario(date, CLUBS);

  it('counts the first attempt and marks retries as practice', () => {
    const store = emptyDailyStore();
    const s = scenarioOn('2026-12-20');
    expect(isOfficialAttempt(store, s)).toBe(true);
    expect(recordDailyAttempt(store, s, attempt(false), '2026-12-20').official).toBe(true);
    expect(isOfficialAttempt(store, s)).toBe(false);
    expect(recordDailyAttempt(store, s, attempt(true), '2026-12-20').official).toBe(false);
    const day = store.days['2026-12-20'];
    expect(day.official?.success).toBe(false);
    expect(day.practiceCount).toBe(1);
    expect(day.lastPractice?.success).toBe(true);
    expect(computeDailyStats(store, '2026-12-20')).toEqual({ played: 1, won: 0, streak: 0, bestStreak: 0 });
  });

  it('tracks the current and best streak of days won', () => {
    const store = emptyDailyStore();
    for (const date of ['2026-12-20', '2026-12-21', '2026-12-22']) recordDailyAttempt(store, scenarioOn(date), attempt(true), date);
    expect(store.streak).toBe(3);
    expect(store.bestStreak).toBe(3);
    // the next day, before playing: the streak is still alive
    expect(computeDailyStats(store, '2026-12-23').streak).toBe(3);
    // a missed day breaks it
    expect(computeDailyStats(store, '2026-12-24').streak).toBe(0);
    recordDailyAttempt(store, scenarioOn('2026-12-23'), attempt(false), '2026-12-23');
    expect(store.streak).toBe(0);
    expect(store.bestStreak).toBe(3);
    recordDailyAttempt(store, scenarioOn('2026-12-24'), attempt(true), '2026-12-24');
    expect(computeDailyStats(store, '2026-12-24')).toEqual({ played: 5, won: 4, streak: 1, bestStreak: 3 });
  });

  it('counts an attempt left unfinished (page closed mid-match) as left early', () => {
    const store = emptyDailyStore();
    const s = scenarioOn('2026-12-20');
    markOfficialStarted(store, s, 5);
    expect(isOfficialAttempt(store, s)).toBe(false);
    // still running in this page: not settled
    expect(settlePendingAttempts(store, '2026-12-20')).toBe(false);
    // finishing it normally replaces the mark
    const copy = JSON.parse(JSON.stringify(store));
    expect(recordDailyAttempt(copy, s, attempt(true), '2026-12-20').official).toBe(true);
    expect(copy.days['2026-12-20'].official.pending).toBeUndefined();
    expect(copy.days['2026-12-20'].official.success).toBe(true);
    // a later page finds it pending: it counts, as a loss
    expect(settlePendingAttempts(store)).toBe(true);
    const official = store.days['2026-12-20'].official!;
    expect([official.abandoned, official.success, official.pending]).toEqual([true, false, undefined]);
    expect(recordDailyAttempt(store, s, attempt(true), '2026-12-20').official).toBe(false);
    // the engine failing to start gives the attempt back
    const fresh = emptyDailyStore();
    markOfficialStarted(fresh, s);
    clearOfficialStart(fresh, s);
    expect(isOfficialAttempt(fresh, s)).toBe(true);
  });

  it('saves to and loads from localStorage, surviving broken data', () => {
    const storage = memoryStorage();
    const store = emptyDailyStore();
    recordDailyAttempt(store, scenarioOn('2026-12-20'), attempt(true), '2026-12-20');
    expect(saveDailyStore(store, storage)).toBe(true);
    expect(JSON.parse(storage.data.get(DAILY_STORAGE_KEY)!).streak).toBe(1);
    expect(loadDailyStore(storage)).toEqual(store);

    storage.data.set(DAILY_STORAGE_KEY, '{not json');
    expect(loadDailyStore(storage)).toEqual(emptyDailyStore());
    storage.data.set(DAILY_STORAGE_KEY, JSON.stringify({ days: { nope: {}, '2026-12-21': { official: { my: 'x' } } } }));
    expect(loadDailyStore(storage).days['2026-12-21'].official).toBeNull();
    expect(loadDailyStore(null)).toEqual(emptyDailyStore());
    const throwing: KeyValueStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadDailyStore(throwing)).toEqual(emptyDailyStore());
    expect(saveDailyStore(store, throwing)).toBe(false);
  });
});
