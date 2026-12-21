// Daily Challenge: one short late-game scenario per UTC day, the same for everyone ("0–1 down at
// 80', win it"). Played with the real match engine from the scenario's minute and score
// (MatchSessionOptions.scenario). The first attempt of the day counts for the streak; retries are
// practice. Results, the streak and the best streak live in localStorage; the result is shared as
// a Wordle-style text with a minute-by-minute goal grid and a link back to the game (?daily).
//
// The pure parts (date -> challenge number, the seeded scenario generator, result evaluation,
// share text, streak bookkeeping) are exported for tests; openDailyChallenge() opens the screen
// (the title menu and the ?daily deep link both load this module lazily).

import { HasMatchSessionRunner, StartMatchSession, type MatchResult } from '../../app/matchsession';
import { GetDB } from '../../game/globals';
import type { SideSelection } from '../../game/menu/menutask';
import { track } from '../analytics';
import { h } from '../dom';
import { icon } from '../icons';
import { withNav } from '../nav';
import { back, pushScreen, setMenuLayerVisible, type Screen } from '../router';
import { gameUrl, share } from '../share';
import { getTeamInfo, teamCrest, type TeamInfo } from '../teams';
import { IsAssetsUpdatedError, showGameUpdated } from '../update';
import { HINT_BACK, HINT_NAVIGATE, HINT_SELECT, button, screenFrame, segmentedRow, showModal } from '../widgets';
import { listControllers, type ControllerEntry } from './controllerselect';
import { DEFAULT_TIPS, createLoadingScreen } from './loading';
import { showTitleScreen } from './title';

// ============================================================================ dates

/** challenge #1 */
export const DAILY_LAUNCH_DATE = '2026-12-20';
const DAY_MS = 86_400_000;

/** "YYYY-MM-DD" of a moment, in UTC (everyone gets the same challenge at the same time) */
export function utcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function dayIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

function dateKeyOfDayIndex(index: number): string {
  return new Date(index * DAY_MS).toISOString().slice(0, 10);
}

/** challenge number of a date: #1 on the launch day (dates before it count as the launch day) */
export function dailyNumber(dateKey: string): number {
  return Math.max(1, dayIndex(dateKey) - dayIndex(DAILY_LAUNCH_DATE) + 1);
}

/** date of a challenge number */
export function dailyDateKey(number: number): string {
  return dateKeyOfDayIndex(dayIndex(DAILY_LAUNCH_DATE) + Math.max(1, Math.floor(number)) - 1);
}

export function previousDateKey(dateKey: string): string {
  return dateKeyOfDayIndex(dayIndex(dateKey) - 1);
}

/** ms until the next challenge (next UTC midnight) */
export function msUntilNextDaily(now: Date = new Date()): number {
  const next = (Math.floor(now.getTime() / DAY_MS) + 1) * DAY_MS;
  return Math.max(0, next - now.getTime());
}

/** 5h 03m 09s -> "5h 03m" */
export function formatShortCountdown(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`;
}

/** 5h 03m 09s -> "05:03:09" */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

// ============================================================================ seeded randomness

/** FNV-1a 32-bit string hash */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, deterministic PRNG (0 <= x < 1) */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

function intBetween(rng: () => number, min: number, max: number): number {
  return min + (Math.floor(rng() * (max - min + 1)) % (max - min + 1));
}

// ============================================================================ scenarios

/** what you have to do: win / at least draw / concede nothing / win by two or more */
export type DailyGoal = 'win' | 'draw' | 'cleansheet' | 'winby2';

interface DailyTemplate {
  id: string;
  title: string;
  /** starting scores from your side: [yours, theirs] */
  scores: readonly (readonly [number, number])[];
  /** match minutes to play: [min, max] (5 .. 12) */
  minutes: readonly [number, number];
  goal: DailyGoal;
  /** CPU strength (config match_difficulty) */
  difficulty: number;
  /** appearances per cycle of the template deck */
  weight: number;
  level: 'Tricky' | 'Hard' | 'Very hard';
}

const TEMPLATES: readonly DailyTemplate[] = [
  { id: 'comeback', title: 'The comeback', scores: [[0, 1], [1, 2]], minutes: [10, 12], goal: 'win', difficulty: 0.42, weight: 2, level: 'Very hard' },
  { id: 'equaliser', title: 'Rescue a point', scores: [[0, 1], [1, 2], [2, 3]], minutes: [7, 10], goal: 'draw', difficulty: 0.5, weight: 2, level: 'Hard' },
  { id: 'winner', title: 'Find a winner', scores: [[0, 0], [1, 1], [2, 2]], minutes: [7, 10], goal: 'win', difficulty: 0.5, weight: 2, level: 'Hard' },
  { id: 'death', title: 'Win it at the death', scores: [[1, 1], [2, 2]], minutes: [5, 6], goal: 'win', difficulty: 0.4, weight: 1, level: 'Very hard' },
  { id: 'holdon', title: 'Hold on', scores: [[1, 0], [2, 1]], minutes: [8, 12], goal: 'win', difficulty: 0.62, weight: 2, level: 'Tricky' },
  { id: 'cleansheet', title: 'Shut them out', scores: [[1, 0], [2, 0]], minutes: [8, 10], goal: 'cleansheet', difficulty: 0.6, weight: 2, level: 'Tricky' },
  { id: 'killoff', title: 'Kill the game', scores: [[1, 0], [2, 1]], minutes: [8, 11], goal: 'winby2', difficulty: 0.48, weight: 2, level: 'Hard' },
  { id: 'miracle', title: 'Mission impossible?', scores: [[0, 2], [1, 3]], minutes: [11, 12], goal: 'draw', difficulty: 0.38, weight: 1, level: 'Very hard' },
];

export interface DailyScenario {
  number: number;
  /** UTC date, YYYY-MM-DD */
  date: string;
  templateId: string;
  title: string;
  level: DailyTemplate['level'];
  homeTeamID: number;
  awayTeamID: number;
  /** the side you play: -1 home, 1 away (SideSelection.side) */
  userSide: -1 | 1;
  /** the clock starts here; full time at 90' */
  startMinute: number;
  /** match minutes to play (90 - startMinute) */
  minutes: number;
  homeGoals: number;
  awayGoals: number;
  goal: DailyGoal;
  /** 0 .. 1, MatchSessionOptions.matchDuration (how fast the clock runs) */
  matchDuration: number;
  /** 0 .. 1, MatchSessionOptions.difficulty */
  difficulty: number;
  /** the side that is behind kicks off (as if it had just conceded); level: you */
  kickOffTeamID: 0 | 1;
}

/** real seconds of open play the clock runs for at most (the rest of the challenge is set pieces) */
const TARGET_PLAY_SECONDS = 150;

/** C++ Match: the clock runs 1 / (match_duration * 0.2 + 0.05) times faster than real time */
export function realSecondsPerMatchMinute(matchDuration: number): number {
  return 60 * (matchDuration * 0.2 + 0.05);
}

/** the slowest clock (most real play per minute) that keeps the open play under ~2.5 minutes */
export function dailyMatchDuration(minutes: number): number {
  const factor = TARGET_PLAY_SECONDS / (60 * minutes);
  return Math.round(Math.min(1, Math.max(0, (factor - 0.05) / 0.2)) * 100) / 100;
}

/** rough real time of a challenge (open play + ~40% stoppages: restarts, set pieces, goals) */
export function estimatedRealMinutes(s: Pick<DailyScenario, 'minutes' | 'matchDuration'>): number {
  return (s.minutes * realSecondsPerMatchMinute(s.matchDuration) * 1.4) / 60;
}

const deckLength = TEMPLATES.reduce((n, t) => n + t.weight, 0);
const deckCache: string[][] = [];

/**
 * Template ids of one cycle of challenges: every template appears `weight` times per cycle in a
 * seeded order, never twice in a row (also across cycles: the first draw avoids the previous
 * cycle's last). Built cycle by cycle from #1, so it is the same for everyone.
 */
function templateDeck(cycle: number): string[] {
  for (let c = deckCache.length; c <= cycle; c++) {
    const rng = seededRandom(hashString(`daily-deck:${c}`));
    const remaining = new Map<string, number>(TEMPLATES.map((t) => [t.id, t.weight]));
    let previous = c > 0 ? deckCache[c - 1][deckLength - 1] : '';
    const deck: string[] = [];
    for (let left = deckLength; left > 0; left--) {
      const ids = [...remaining.keys()].filter((id) => remaining.get(id)! > 0);
      const candidates = ids.filter((id) => id !== previous);
      // an id that would otherwise be left with no gaps to fill must go now
      const forced = candidates.find((id) => remaining.get(id)! * 2 > left);
      let id: string;
      if (forced) id = forced;
      else if (candidates.length === 0) id = ids[0];
      else {
        let total = 0;
        for (const cand of candidates) total += remaining.get(cand)!;
        let r = rng() * total;
        id = candidates[candidates.length - 1];
        for (const cand of candidates) {
          r -= remaining.get(cand)!;
          if (r < 0) {
            id = cand;
            break;
          }
        }
      }
      deck.push(id);
      remaining.set(id, remaining.get(id)! - 1);
      previous = id;
    }
    deckCache.push(deck);
  }
  return deckCache[cycle];
}

/** template of a challenge number */
function templateForNumber(number: number): DailyTemplate {
  const index = Math.max(0, number - 1);
  const id = templateDeck(Math.floor(index / deckLength))[index % deckLength];
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
}

/** the template ids of challenges first .. first + count - 1 (tests, balancing) */
export function dailyTemplateSequence(first: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => templateForNumber(first + i).id);
}

/** clubs the daily challenge can use: the database's own clubs (not national or career sides) */
export function dailyTeamIDs(): number[] {
  try {
    const db = GetDB();
    return db.teams
      .filter((t) => !t.national && t.id < 9000 && db.players.filter((p) => p.team_id === t.id).length >= 11)
      .map((t) => t.id)
      .sort((a, b) => a - b);
  } catch {
    return [];
  }
}

/** the scenario of a date (deterministic: same date + same clubs = same challenge) */
export function generateDailyScenario(dateKey: string, teamIDs: readonly number[]): DailyScenario {
  if (teamIDs.length < 2) throw new Error('the daily challenge needs two clubs');
  const number = dailyNumber(dateKey);
  const date = dailyDateKey(number);
  const template = templateForNumber(number);
  const rng = seededRandom(hashString(`football-career-daily:${date}`));

  const ids = [...teamIDs].sort((a, b) => a - b);
  const userIndex = Math.floor(rng() * ids.length) % ids.length;
  let oppIndex = Math.floor(rng() * (ids.length - 1)) % (ids.length - 1);
  if (oppIndex >= userIndex) oppIndex++;
  const userSide: -1 | 1 = rng() < 0.5 ? -1 : 1;
  const [mine, theirs] = pick(rng, template.scores);
  const minutes = intBetween(rng, template.minutes[0], template.minutes[1]);
  const userTeam = ids[userIndex];
  const oppTeam = ids[oppIndex];
  const userIsHome = userSide === -1;
  const userTeamSlot: 0 | 1 = userIsHome ? 0 : 1;
  const kickOffTeamID: 0 | 1 = mine > theirs ? ((1 - userTeamSlot) as 0 | 1) : userTeamSlot;

  return {
    number,
    date,
    templateId: template.id,
    title: template.title,
    level: template.level,
    homeTeamID: userIsHome ? userTeam : oppTeam,
    awayTeamID: userIsHome ? oppTeam : userTeam,
    userSide,
    startMinute: 90 - minutes,
    minutes,
    homeGoals: userIsHome ? mine : theirs,
    awayGoals: userIsHome ? theirs : mine,
    goal: template.goal,
    matchDuration: dailyMatchDuration(minutes),
    difficulty: template.difficulty,
    kickOffTeamID,
  };
}

/** [yours, theirs] for a home/away score */
export function fromUserSide(s: Pick<DailyScenario, 'userSide'>, homeGoals: number, awayGoals: number): [number, number] {
  return s.userSide === -1 ? [homeGoals, awayGoals] : [awayGoals, homeGoals];
}

export function startingScore(s: DailyScenario): [number, number] {
  return fromUserSide(s, s.homeGoals, s.awayGoals);
}

/** "0–1 down at 80'" / "1–1 at 85'" / "2–0 up at 82'" (your score first) */
export function describeSituation(s: DailyScenario): string {
  const [my, their] = startingScore(s);
  const state = my < their ? ' down' : my > their ? ' up' : '';
  return `${my}–${their}${state} at ${s.startMinute}'`;
}

export const GOAL_LABELS: Record<DailyGoal, string> = {
  win: 'Win it',
  draw: "Don't lose",
  cleansheet: 'Keep a clean sheet',
  winby2: 'Win by 2+',
};

/** the briefing sentence */
export function describeGoal(s: DailyScenario): string {
  const [my, their] = startingScore(s);
  const m = `${s.minutes} minutes`;
  switch (s.templateId) {
    case 'comeback':
      return `You're ${my}–${their} down with ${m} left. Turn it around and win.`;
    case 'equaliser':
      return `${m} to go and you trail ${my}–${their}. Find the equaliser: a draw or better completes it.`;
    case 'winner':
      return `It's ${my}–${their} with ${m} left. Score the winner.`;
    case 'death':
      return `${my}–${their} with ${m} plus stoppage time left. Win it at the death.`;
    case 'holdon':
      return `You lead ${my}–${their} with ${m} left. See it out: any win counts.`;
    case 'cleansheet':
      return `You lead ${my}–${their}. Don't concede in the last ${m}.`;
    case 'killoff':
      return `${my}–${their} up with ${m} left. Win by two or more goals.`;
    case 'miracle':
      return `${my}–${their} down, ${m} left. Rescue a draw, or better.`;
    default:
      return `${describeSituation(s)}: ${GOAL_LABELS[s.goal]}.`;
  }
}

// ============================================================================ results

export interface DailyGoalEvent {
  /** match minute (MatchMinute: 81 = 80:00 .. 80:59; 91+ = stoppage time) */
  minute: number;
  /** scored by your team (own goals count for the team that benefits) */
  mine: boolean;
}

export interface DailyAttempt {
  /** final score, yours first (including the starting score) */
  my: number;
  their: number;
  success: boolean;
  /** quit before full time (or the page was closed during the attempt that counts) */
  abandoned: boolean;
  /** goals scored during the challenge, in order */
  goals: DailyGoalEvent[];
  /** Date.now() when it ended */
  at: number;
  /** the attempt that counts was started but has not finished yet */
  pending?: boolean;
}

/** did the final score meet the scenario's goal? */
export function goalMet(s: DailyScenario, my: number, their: number): boolean {
  const [, theirStart] = startingScore(s);
  switch (s.goal) {
    case 'win':
      return my > their;
    case 'draw':
      return my >= their;
    case 'cleansheet':
      return their <= theirStart;
    case 'winby2':
      return my - their >= 2;
  }
}

/** turns a match result into an attempt */
export function evaluateDailyAttempt(s: DailyScenario, result: Pick<MatchResult, 'homeGoals' | 'awayGoals' | 'events' | 'abandoned'>, now = Date.now()): DailyAttempt {
  const [my, their] = fromUserSide(s, result.homeGoals, result.awayGoals);
  const userTeam = s.userSide === -1 ? 0 : 1;
  const goals = result.events
    .filter((e) => e.type === 'goal' || e.type === 'owngoal')
    .map((e) => ({ minute: Math.round(e.minute), mine: (e.type === 'owngoal' ? 1 - e.teamID : e.teamID) === userTeam }))
    .sort((a, b) => a.minute - b.minute);
  return { my, their, success: !result.abandoned && goalMet(s, my, their), abandoned: result.abandoned, goals, at: now };
}

/** one cell per match minute of the challenge plus one for stoppage time: '' / 'for' / 'against' / 'both' */
export function timelineCells(s: DailyScenario, goals: readonly DailyGoalEvent[]): ('' | 'for' | 'against' | 'both')[] {
  const cells: ('' | 'for' | 'against' | 'both')[] = Array.from({ length: s.minutes + 1 }, () => '');
  for (const g of goals) {
    const i = Math.min(cells.length - 1, Math.max(0, Math.min(91, g.minute) - s.startMinute - 1));
    const kind = g.mine ? 'for' : 'against';
    cells[i] = cells[i] === '' || cells[i] === kind ? kind : 'both';
  }
  return cells;
}

const CELL_EMOJI = { '': '⬛', for: '🟩', against: '🟥', both: '🟨' } as const;

export function timelineEmoji(s: DailyScenario, goals: readonly DailyGoalEvent[]): string {
  return timelineCells(s, goals)
    .map((c) => CELL_EMOJI[c])
    .join('');
}

/** "Won 2–1" / "Drew 1–1" / "Lost 0–1" / "Left early" */
export function describeOutcome(a: DailyAttempt): string {
  if (a.abandoned) return 'Left early';
  const word = a.my > a.their ? 'Won' : a.my < a.their ? 'Lost' : 'Drew';
  return `${word} ${a.my}–${a.their}`;
}

/**
 * The text that gets shared:
 *   Football Career Daily #1 ⚽
 *   0–1 down at 80' · Win it
 *   Won 2–1 ✅
 *   ⬛⬛🟩⬛⬛⬛⬛⬛🟩⬛⬛
 *   Streak 3 🔥
 * (the link is added by share())
 */
export function buildShareText(s: DailyScenario, a: DailyAttempt, o: { practice?: boolean; streak?: number } = {}): string {
  const lines = [
    `Football Career Daily #${s.number} ⚽${o.practice ? ' (practice)' : ''}`,
    `${describeSituation(s)} · ${GOAL_LABELS[s.goal]}`,
    `${describeOutcome(a)} ${a.success ? '✅' : '❌'}`,
    timelineEmoji(s, a.goals),
  ];
  if (!o.practice && (o.streak ?? 0) > 0) lines.push(`Streak ${o.streak} 🔥`);
  return lines.join('\n');
}

/** link back to the game, opening the daily challenge */
export function dailyShareUrl(): string {
  return gameUrl({ daily: '1', ref: 'daily' });
}

// ============================================================================ storage

export const DAILY_STORAGE_KEY = 'football.daily';

export interface DailyDayRecord {
  number: number;
  /** the first attempt of the day: the one that counts for the streak */
  official: DailyAttempt | null;
  /** later attempts are practice: how many, and the last one */
  practiceCount: number;
  lastPractice?: DailyAttempt;
}

export interface DailyStore {
  version: 1;
  /** by UTC date */
  days: Record<string, DailyDayRecord>;
  /** current and best streak of challenges won in a row (as of the last result) */
  streak: number;
  bestStreak: number;
}

/** what the store needs from localStorage (tests pass an in-memory one) */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): KeyValueStore | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function emptyDailyStore(): DailyStore {
  return { version: 1, days: {}, streak: 0, bestStreak: 0 };
}

function isAttempt(v: unknown): v is DailyAttempt {
  const a = v as DailyAttempt | null;
  return !!a && typeof a === 'object' && typeof a.my === 'number' && typeof a.their === 'number' && typeof a.success === 'boolean' && Array.isArray(a.goals);
}

/** reads the store; anything missing or broken reads as empty */
export function loadDailyStore(storage: KeyValueStore | null = browserStorage()): DailyStore {
  const store = emptyDailyStore();
  try {
    const raw = storage?.getItem(DAILY_STORAGE_KEY);
    if (!raw) return store;
    const parsed = JSON.parse(raw) as Partial<DailyStore>;
    if (!parsed || typeof parsed !== 'object' || !parsed.days || typeof parsed.days !== 'object') return store;
    for (const [date, day] of Object.entries(parsed.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day || typeof day !== 'object') continue;
      store.days[date] = {
        number: typeof day.number === 'number' ? day.number : dailyNumber(date),
        official: isAttempt(day.official) ? day.official : null,
        practiceCount: typeof day.practiceCount === 'number' ? day.practiceCount : 0,
        lastPractice: isAttempt(day.lastPractice) ? day.lastPractice : undefined,
      };
    }
    store.streak = typeof parsed.streak === 'number' ? parsed.streak : 0;
    store.bestStreak = typeof parsed.bestStreak === 'number' ? parsed.bestStreak : 0;
  } catch {
    // private mode / corrupt data: start over
  }
  return store;
}

export function saveDailyStore(store: DailyStore, storage: KeyValueStore | null = browserStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(DAILY_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export interface DailyStats {
  /** attempts that counted / of those won */
  played: number;
  won: number;
  /** challenges won in a row, up to today (or yesterday while today is still open) */
  streak: number;
  bestStreak: number;
}

/** longest run of consecutive days won */
function longestRun(store: DailyStore): number {
  const won = Object.keys(store.days)
    .filter((d) => store.days[d].official?.success && !store.days[d].official?.pending)
    .map(dayIndex)
    .sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < won.length; i++) {
    run = i > 0 && won[i] === won[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

export function computeDailyStats(store: DailyStore, todayKey: string): DailyStats {
  let played = 0;
  let won = 0;
  for (const day of Object.values(store.days)) {
    if (!day.official || day.official.pending) continue;
    played++;
    if (day.official.success) won++;
  }
  const isWon = (key: string) => {
    const o = store.days[key]?.official;
    return !!o && !o.pending && o.success;
  };
  const today = store.days[todayKey]?.official;
  let streak = 0;
  if (!today || today.pending || today.success) {
    let key = today && !today.pending ? todayKey : previousDateKey(todayKey);
    while (isWon(key)) {
      streak++;
      key = previousDateKey(key);
    }
  }
  return { played, won, streak, bestStreak: Math.max(store.bestStreak, longestRun(store), streak) };
}

function dayRecord(store: DailyStore, s: DailyScenario): DailyDayRecord {
  return (store.days[s.date] ??= { number: s.number, official: null, practiceCount: 0 });
}

/** true when the next attempt at this scenario counts for the streak */
export function isOfficialAttempt(store: DailyStore, s: DailyScenario): boolean {
  return !store.days[s.date]?.official;
}

/**
 * The attempt that counts has started: it is stored as "left early" until it finishes, so closing
 * the page mid-match can't be used to get a second try.
 */
export function markOfficialStarted(store: DailyStore, s: DailyScenario, now = Date.now()): void {
  const [my, their] = startingScore(s);
  dayRecord(store, s).official = { my, their, success: false, abandoned: true, goals: [], at: now, pending: true };
}

/** forgets an attempt that never got going (the engine failed to start) */
export function clearOfficialStart(store: DailyStore, s: DailyScenario): void {
  const day = store.days[s.date];
  if (day?.official?.pending) day.official = null;
}

/** an official attempt left pending by an earlier page (closed mid-match) counts as left early */
export function settlePendingAttempts(store: DailyStore, except?: string): boolean {
  let changed = false;
  for (const [date, day] of Object.entries(store.days)) {
    if (day.official?.pending && date !== except) {
      delete day.official.pending;
      changed = true;
    }
  }
  return changed;
}

/** stores a finished attempt; returns whether it was the one that counts */
export function recordDailyAttempt(store: DailyStore, s: DailyScenario, attempt: DailyAttempt, todayKey: string): { official: boolean } {
  const day = dayRecord(store, s);
  const official = !day.official || !!day.official.pending;
  if (official) {
    day.official = { ...attempt };
    delete day.official.pending;
  } else {
    day.practiceCount++;
    day.lastPractice = attempt;
  }
  const stats = computeDailyStats(store, todayKey);
  store.streak = stats.streak;
  store.bestStreak = stats.bestStreak;
  return { official };
}

// ============================================================================ session state

/** date of the official attempt being played right now (its pending mark must not be settled) */
let activeOfficialDate: string | null = null;
/** controller picked on the daily screen (by kind + name, indices change when pads come and go) */
let chosenController: { kind: ControllerEntry['kind']; name: string } | null = null;

function todayScenario(now = new Date()): DailyScenario | null {
  try {
    return generateDailyScenario(utcDateKey(now), dailyTeamIDs());
  } catch {
    return null;
  }
}

function currentStore(): DailyStore {
  const store = loadDailyStore();
  if (settlePendingAttempts(store, activeOfficialDate ?? undefined)) {
    const stats = computeDailyStats(store, utcDateKey());
    store.streak = stats.streak;
    store.bestStreak = stats.bestStreak;
    saveDailyStore(store);
  }
  return store;
}

export interface DailyMenuInfo {
  number: number;
  done: boolean;
  success: boolean | null;
  /** one line for the title menu */
  sub: string;
}

/** today's number and status for the title screen's menu entry */
export function dailyMenuInfo(now = new Date()): DailyMenuInfo {
  const today = utcDateKey(now);
  const number = dailyNumber(today);
  const scenario = todayScenario(now);
  const store = currentStore();
  const official = store.days[today]?.official;
  const stats = computeDailyStats(store, today);
  if (official && !official.pending) {
    const streak = stats.streak > 0 ? ` · streak ${stats.streak} 🔥` : '';
    return { number, done: true, success: official.success, sub: `${official.success ? 'Done ✅' : 'Missed ❌'}${streak} · next in ${formatShortCountdown(msUntilNextDaily(now))}` };
  }
  const what = scenario ? `${describeSituation(scenario)} · ${GOAL_LABELS[scenario.goal]}` : 'A new late-game scenario every day';
  return { number, done: false, success: null, sub: `Today: ${what}` };
}

// ============================================================================ UI

function pickController(entries: ControllerEntry[]): ControllerEntry {
  if (chosenController) {
    const same = entries.find((e) => e.kind === chosenController!.kind && e.name === chosenController!.name) ?? entries.find((e) => e.kind === chosenController!.kind);
    if (same) return same;
  }
  const pad = entries.find((e) => e.kind === 'gamepad');
  if (pad) return pad;
  const touch = entries.find((e) => e.kind === 'touch');
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  if (touch && coarse) return touch;
  return entries.find((e) => e.kind === 'keyboard') ?? entries[0];
}

function formatDate(dateKey: string): string {
  try {
    return new Date(`${dateKey}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  } catch {
    return dateKey;
  }
}

function teamBlock(info: TeamInfo, side: 'home' | 'away', isUser: boolean): HTMLElement {
  return h(
    'div',
    { class: `daily-team daily-team--${side} ${isUser ? 'is-user' : ''}`, style: `--c1: ${info.color1}; --c2: ${info.color2}` },
    teamCrest(info, 'crest--lg'),
    h('div', { class: 'daily-team-name' }, info.name),
    h('div', { class: 'daily-team-tag' }, isUser ? h('span', { class: 'daily-you' }, 'You') : h('span', { class: 'daily-cpu' }, 'CPU'), h('span', {}, side === 'home' ? 'Home' : 'Away')),
  );
}

function timelineView(s: DailyScenario, goals: readonly DailyGoalEvent[]): HTMLElement {
  const cells = timelineCells(s, goals);
  return h(
    'div',
    { class: 'daily-timeline', style: `--n: ${cells.length}`, role: 'img', 'aria-label': `Goals by minute: ${goals.length ? goals.map((g) => `${g.minute}' ${g.mine ? 'for you' : 'against'}`).join(', ') : 'none'}` },
    h(
      'div',
      { class: 'daily-cells' },
      cells.map((c, i) => h('span', { class: `daily-cell ${c ? `is-${c}` : ''}`, title: i === cells.length - 1 ? 'Stoppage time' : `${s.startMinute + i + 1}'` })),
    ),
    h('div', { class: 'daily-cells-axis' }, h('span', {}, `${s.startMinute}'`), h('span', {}, "90'"), h('span', {}, '+')),
  );
}

function statBox(label: string, value: string, extra = ''): HTMLElement {
  return h('div', { class: `daily-stat ${extra}` }, h('span', { class: 'daily-stat-value' }, value), h('span', { class: 'daily-stat-label' }, label));
}

export interface DailyScreenOptions {
  /** the attempt that just finished (shows the result view first) */
  justPlayed?: { attempt: DailyAttempt; official: boolean };
}

/** the daily challenge screen: today's scenario, your result, streak, share, play */
export function createDailyScreen(o: DailyScreenOptions = {}): Screen {
  const scenario = todayScenario();
  if (!scenario) {
    const el = screenFrame({
      id: 'daily',
      kicker: 'Daily Challenge',
      title: 'Not available',
      onBack: () => back(),
      background: 'stadium',
      body: [h('div', { class: 'panel daily-empty' }, h('p', { class: 'muted' }, 'The club database is not loaded, so there is no challenge to play right now.'))],
      hints: [HINT_BACK],
    });
    return withNav({ el }, { onBack: () => back() });
  }

  const store = currentStore();
  const today = scenario.date;
  const day = store.days[today];
  const official = day?.official && !day.official.pending ? day.official : null;
  const stats = computeDailyStats(store, today);
  const home = getTeamInfo(scenario.homeTeamID);
  const away = getTeamInfo(scenario.awayTeamID);
  const userIsHome = scenario.userSide === -1;
  const shown = o.justPlayed ?? (official ? { attempt: official, official: true } : null);

  // ----- briefing
  const brief = h(
    'section',
    { class: 'panel daily-brief' },
    h('div', { class: 'daily-brief-head' }, h('span', { class: 'daily-number' }, `#${scenario.number}`), h('span', { class: 'daily-date' }, formatDate(today)), h('span', { class: `daily-level daily-level--${scenario.level.replace(/\s+/g, '-').toLowerCase()}` }, scenario.level)),
    h(
      'div',
      { class: 'daily-matchup' },
      teamBlock(home, 'home', userIsHome),
      h(
        'div',
        { class: 'daily-board' },
        h('div', { class: 'daily-minute' }, `${scenario.startMinute}'`),
        h('div', { class: 'daily-score' }, h('span', {}, String(scenario.homeGoals)), h('span', { class: 'daily-score-sep' }, '–'), h('span', {}, String(scenario.awayGoals))),
        h('div', { class: 'daily-left' }, `${scenario.minutes} min left`),
      ),
      teamBlock(away, 'away', !userIsHome),
    ),
    h('div', { class: 'daily-goal' }, h('span', { class: 'daily-goal-icon' }, icon('target')), h('div', {}, h('div', { class: 'daily-goal-label' }, GOAL_LABELS[scenario.goal]), h('p', { class: 'daily-goal-text' }, describeGoal(scenario)))),
    h(
      'div',
      { class: 'daily-facts' },
      h('span', { class: 'daily-fact' }, icon('clock'), `≈ ${Math.max(1, Math.round(estimatedRealMinutes(scenario)))} min`),
      h('span', { class: 'daily-fact' }, icon('shirt'), `You play ${userIsHome ? home.shortName : away.shortName}`),
      h('span', { class: 'daily-fact' }, icon('calendar'), 'Same challenge for everyone today'),
    ),
  );

  // ----- result / status
  const countdown = h('span', { class: 'daily-countdown-time' }, formatCountdown(msUntilNextDaily()));
  const statsRow = h(
    'div',
    { class: 'daily-stats' },
    statBox('Played', String(stats.played)),
    statBox('Won', stats.played ? `${Math.round((stats.won / stats.played) * 100)}%` : '–'),
    statBox('Streak', `${stats.streak}`, stats.streak > 0 ? 'is-hot' : ''),
    statBox('Best', String(stats.bestStreak)),
  );

  let shareText = '';
  let statusBody: HTMLElement[];
  if (shown) {
    const a = shown.attempt;
    const practice = !shown.official;
    shareText = buildShareText(scenario, a, { practice, streak: stats.streak });
    const [hg, ag] = userIsHome ? [a.my, a.their] : [a.their, a.my];
    statusBody = [
      h(
        'div',
        { class: `daily-verdict ${a.success ? 'is-success' : 'is-fail'}` },
        h('span', { class: 'daily-verdict-mark', 'aria-hidden': 'true' }, a.success ? '✓' : '✕'),
        h(
          'div',
          {},
          h('div', { class: 'daily-verdict-kicker' }, practice ? 'Practice' : o.justPlayed ? 'Full time' : "Today's result"),
          h('div', { class: 'daily-verdict-title' }, a.success ? 'Challenge complete' : a.abandoned ? 'You left early' : 'Not this time'),
        ),
        h('div', { class: 'daily-final' }, teamCrest(home, 'crest--sm'), h('span', { class: 'daily-final-score' }, `${hg}–${ag}`), teamCrest(away, 'crest--sm')),
      ),
      timelineView(scenario, a.goals),
      h('pre', { class: 'daily-share-preview', 'aria-label': 'Share text' }, `${shareText}\n${dailyShareUrl()}`),
      practice && official ? h('p', { class: 'daily-note muted small' }, `Your attempt that counts: ${describeOutcome(official)} ${official.success ? '✅' : '❌'}. Practice doesn't change your streak.`) : null,
    ].filter((x): x is HTMLElement => !!x);
  } else {
    statusBody = [
      h('div', { class: 'daily-ready' }, h('span', { class: 'daily-ready-icon' }, icon('whistle')), h('div', {}, h('div', { class: 'daily-ready-title' }, 'Ready when you are'), h('p', { class: 'muted small' }, 'Your first attempt counts for your streak. You can retry as often as you like afterwards, as practice.'))),
    ];
  }

  // controller choice (only when there is one to make)
  const entries = listControllers();
  let controller = pickController(entries);
  const controllerRow =
    entries.length > 1
      ? segmentedRow<number>({
          label: 'Play with',
          options: entries.map((e) => ({ value: e.controllerID, label: e.name })),
          value: controller.controllerID,
          onChange: (id) => {
            controller = entries.find((e) => e.controllerID === id) ?? controller;
            chosenController = { kind: controller.kind, name: controller.name };
          },
        }).el
      : null;

  const status = h(
    'section',
    { class: 'panel daily-status' },
    ...statusBody,
    statsRow,
    h('div', { class: 'daily-countdown' }, icon('clock'), h('span', {}, 'Next challenge in'), countdown),
    controllerRow,
  );

  // ----- actions
  const doShare = () => {
    if (!shown) return;
    void share({ kind: 'daily-result', title: `Football Career Daily #${scenario.number}`, text: shareText, url: dailyShareUrl() });
  };
  const play = () => void launchDaily(scenario, controller);
  const officialNext = isOfficialAttempt(store, scenario);
  const actions = shown
    ? [
        button('Share result', doShare, { kind: 'primary', icon: 'share', attrs: { 'data-nav-default': true } }),
        button(officialNext ? 'Play' : 'Practice', play, { icon: officialNext ? 'play' : 'refresh' }),
      ]
    : [button('Kick off', play, { kind: 'primary', icon: 'whistle', className: 'btn--kickoff', attrs: { 'data-nav-default': true } })];

  const el = screenFrame({
    id: 'daily',
    kicker: `Daily Challenge · #${scenario.number}`,
    title: scenario.title,
    onBack: () => back(),
    background: 'stadium',
    body: [h('div', { class: `daily-layout ${shown ? 'has-result' : ''}` }, shown ? status : brief, shown ? brief : status)],
    hints: [HINT_NAVIGATE, HINT_SELECT, HINT_BACK],
    actions,
  });

  let timer = 0;
  return withNav(
    {
      el,
      onShow() {
        window.clearInterval(timer);
        timer = window.setInterval(() => {
          countdown.textContent = formatCountdown(msUntilNextDaily());
          // a new day began while the screen was open: show the new challenge
          if (utcDateKey() !== today && el.isConnected && !activeOfficialDate) {
            window.clearInterval(timer);
            back();
            pushScreen(createDailyScreen());
          }
        }, 1000);
      },
      onHide() {
        window.clearInterval(timer);
      },
    },
    { onBack: () => back() },
  );
}

/** opens today's challenge on top of the current screen (title menu, ?daily deep links) */
export function openDailyChallenge(): void {
  pushScreen(createDailyScreen());
}

function engineUnavailable(): void {
  showModal({
    kicker: 'Daily Challenge',
    title: 'Match engine not available',
    icon: 'warn',
    body: [h('p', {}, 'The 3D match engine could not start in this browser, so the challenge cannot be played here.')],
    actions: [{ label: 'OK', kind: 'primary' }],
  });
}

/** plays the scenario; shows the daily screen with the result afterwards */
async function launchDaily(scenario: DailyScenario, controller: ControllerEntry): Promise<void> {
  if (!HasMatchSessionRunner()) {
    engineUnavailable();
    return;
  }
  const store = currentStore();
  const official = isOfficialAttempt(store, scenario);
  const home = getTeamInfo(scenario.homeTeamID);
  const away = getTeamInfo(scenario.awayTeamID);
  // controller indices move when pads come and go: find the chosen one again
  const entries = listControllers();
  const chosen = entries.find((e) => e.kind === controller.kind && e.name === controller.name) ?? pickController(entries);
  const sides: SideSelection[] = [{ controllerID: chosen.controllerID, side: scenario.userSide }];
  const loading = createLoadingScreen({
    title: `Daily Challenge #${scenario.number}`,
    subtitle: `${scenario.title} · ${official ? 'counts for your streak' : 'practice'}`,
    home,
    away,
    tips: [describeGoal(scenario), ...DEFAULT_TIPS.slice(0, 6)],
  });
  pushScreen(loading);
  track('daily_started', { number: scenario.number, practice: !official });

  let started = false;
  let result: MatchResult;
  try {
    result = await StartMatchSession({
      homeTeamDatabaseID: scenario.homeTeamID,
      awayTeamDatabaseID: scenario.awayTeamID,
      homeKit: 1,
      awayKit: 2,
      sides,
      matchDuration: scenario.matchDuration,
      difficulty: scenario.difficulty,
      scenario: { homeGoals: scenario.homeGoals, awayGoals: scenario.awayGoals, startMinute: scenario.startMinute, kickOffTeamID: scenario.kickOffTeamID },
      // keep "0–1" and "at 82'" together when the toast wraps on phones
      intro: `Daily #${scenario.number} · ${GOAL_LABELS[scenario.goal]} · ${describeSituation(scenario).replace(/–/g, '\u2060–\u2060').replace(/ at /, '\u00a0at\u00a0')}`,
      title: `Daily Challenge #${scenario.number}`,
      onLoadProgress: (fraction) => {
        loading.setProgress(fraction);
        if (fraction >= 1 && !started) {
          started = true;
          // the match is on screen: from now on the attempt that counts has been used
          setMenuLayerVisible(false);
          if (official) {
            const s = loadDailyStore();
            if (isOfficialAttempt(s, scenario)) {
              markOfficialStarted(s, scenario);
              saveDailyStore(s);
              activeOfficialDate = scenario.date;
            }
          }
        }
      },
    });
  } catch (e) {
    activeOfficialDate = null;
    const s = loadDailyStore();
    clearOfficialStart(s, scenario);
    saveDailyStore(s);
    setMenuLayerVisible(true);
    back(); // leave the loading screen
    const message = e instanceof Error ? e.message : String(e);
    if (/match engine not available/i.test(message)) engineUnavailable();
    else if (IsAssetsUpdatedError(e)) showGameUpdated('Daily challenge');
    else
      showModal({
        kicker: 'Daily Challenge',
        title: 'The match could not be started',
        icon: 'warn',
        body: [h('p', {}, 'Something went wrong while preparing the match.'), h('pre', { class: 'error-detail' }, message)],
      });
    return;
  }
  activeOfficialDate = null;
  setMenuLayerVisible(true);

  const attempt = evaluateDailyAttempt(scenario, result);
  const s = loadDailyStore();
  const recorded = recordDailyAttempt(s, scenario, attempt, utcDateKey());
  saveDailyStore(s);
  track('daily_finished', { number: scenario.number, success: attempt.success, practice: !recorded.official, abandoned: attempt.abandoned });

  showTitleScreen();
  pushScreen(createDailyScreen({ justPlayed: { attempt, official: recorded.official } }));
}
