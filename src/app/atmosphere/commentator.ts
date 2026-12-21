// Turns match moments (matchwatcher.ts) into broadcast-style caption lines (lines.ts):
//
//  - one line bank per situation; the most specific one wins (a late winner, a hat-trick, a
//    header...), and a goal gets a second line a few seconds later with the scoreline context
//  - no repetition: the last few lines of each bank are never picked again, nor any recent text
//  - rate limited: every moment has a priority; a caption is never replaced by a lesser one while
//    it shows, small talk (attacks, tackles, colour) needs a quiet spell and has cooldowns, and
//    plain shots wait a moment so their outcome can replace them without a flicker
//  - captions say which are worth speaking (spoken commentary only reads the big moments)
//
// Time is the match's actual time (ms), which stops during pauses and goal replays.

import { LINES, Ordinal } from './lines';
import type { MatchMoment, MomentType } from './matchwatcher';

export type CaptionKind = 'goal' | 'chance' | 'yellow' | 'red' | 'info' | 'summary';

export interface Caption {
  text: string;
  /** the same line for speech synthesis (scores read "two one", no shouting capitals) */
  speech: string;
  priority: number;
  duration_ms: number;
  kind: CaptionKind;
  /** worth reading aloud */
  speak: boolean;
  /** the line bank it came from */
  key: string;
  /** a short label in front of the line (GOAL, HT, FT) */
  tag?: string;
}

export interface CommentaryNames {
  /** surname (or what is known) of a player by database id; '' when unknown */
  Player(id: number | undefined): string;
  /** a team as the commentator says it */
  Team(teamID: 0 | 1): string;
}

export interface CommentatorOptions {
  random?: () => number;
  /** "be a pro": the user's player (database id) gets a few lines of their own */
  heroID?: number;
}

const PRIORITY: Record<MomentType, number> = {
  goal: 5,
  owngoal: 5,
  fulltime: 5,
  halftime: 5,
  red: 4,
  secondyellow: 4,
  penalty: 4,
  woodwork: 3,
  save: 3,
  nearmiss: 3,
  yellow: 3,
  kickoff: 3,
  shot: 2,
  miss: 2,
  block: 2,
  offside: 2,
  foul: 2,
  corner: 2,
  boxentry: 1,
  attack: 1,
  tackle: 1,
  advantage: 1,
  timecheck: 2,
  calm: 0,
};

/** minimum time between two captions of the same bank family (match ms) */
const COOLDOWN: Partial<Record<string, number>> = {
  attack: 18000,
  'attack.counter': 12000,
  boxentry: 9000,
  tackle: 30000,
  advantage: 25000,
  foul: 8000,
  offside: 8000,
  corner: 5000,
  calm: 40000,
  block: 6000,
  miss: 2500,
  'kickoff.restart': 0,
  timecheck: 0,
};

/** chance (0 .. 1) that a low-priority moment is commented at all */
const CHATTINESS: Partial<Record<MomentType, number>> = {
  attack: 0.55,
  boxentry: 0.7,
  tackle: 0.45,
  advantage: 0.6,
  calm: 0.8,
  corner: 0.85,
  foul: 0.8,
};

/** a quiet spell this long is needed before small talk (priority <= 1) */
const SMALL_TALK_GAP = 5000;
/** plain shots wait this long for their outcome (most arrive within half a second) */
const SHOT_HOLD = 700;
const GOAL_CONTEXT_DELAY = 2900;
/** every caption stays at least this long (unless a goal comes) */
const MIN_DISPLAY = 900;
/** a queued line still waiting this long after it was due is dropped */
const QUEUE_PATIENCE = 2500;

function Capitalize(s: string): string {
  return s.length > 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** the caption text as a speech synthesizer should read it */
export function SpeechText(text: string): string {
  return text
    .replace(/\b(\d+)-(\d+)\b/g, (_m, a: string, b: string) => `${a === '0' ? 'nil' : a} ${b === '0' ? 'nil' : b}`)
    .replace(/\b[A-Z][A-Z-]{2,}\b/g, (w) => w.charAt(0) + w.slice(1).toLowerCase())
    .replace(/\?!/g, '?');
}

export class Commentator {
  protected names: CommentaryNames;
  protected random: () => number;
  protected heroID: number | undefined;
  protected recentByKey = new Map<string, number[]>();
  protected recentTexts: string[] = [];
  protected lastByFamily = new Map<string, number>();
  /** what is on screen */
  protected showing: { priority: number; shownAt: number; until: number } | null = null;
  protected lastCaptionEnd = -1e9;
  /** captions waiting: a shot (held briefly) or a goal's context line */
  protected queue: { due: number; caption: Caption; dropOnMoment: boolean }[] = [];
  protected score: [number, number] = [0, 0];
  protected maxDeficit: [number, number] = [0, 0];

  constructor(names: CommentaryNames, options: CommentatorOptions = {}) {
    this.names = names;
    this.random = options.random ?? Math.random;
    this.heroID = options.heroID;
  }

  /** the caption to show for this moment now (null: say nothing) */
  OnMoment(m: MatchMoment): Caption | null {
    this.score = [m.score[0], m.score[1]];
    for (const t of [0, 1] as const) this.maxDeficit[t] = Math.max(this.maxDeficit[t], m.score[1 - t] - m.score[t]);
    // anything newer replaces a held shot line
    if (m.type !== 'shot') this.queue = this.queue.filter((q) => !q.dropOnMoment);

    const priority = PRIORITY[m.type];
    const now = m.time_ms;
    if (!this.Allowed(m, priority, now)) return null;

    const built = this.Build(m);
    if (!built) return null;
    const { key, family } = built;
    const caption = this.MakeCaption(key, m, priority, built.vars);
    if (!caption) return null;
    if (built.tag) caption.tag = built.tag;
    if (built.duration_ms) caption.duration_ms = built.duration_ms;
    this.lastByFamily.set(family, now);

    if (m.type === 'goal' || m.type === 'owngoal') this.QueueGoalContext(m);
    // a line that only just appeared is read first (no flicker): this one follows a moment later
    if (this.showing && now < this.showing.until && now - this.showing.shownAt < MIN_DISPLAY && priority < 5 && m.type !== 'shot') {
      this.queue.push({ due: this.showing.shownAt + MIN_DISPLAY, caption, dropOnMoment: false });
      return null;
    }
    if (m.type === 'shot' && key === 'shot') {
      // held: its outcome usually follows within a moment and says it all (long-range shots and
      // headers are announced right away: they take longer to arrive and are worth the build-up)
      this.queue.push({ due: now + SHOT_HOLD, caption, dropOnMoment: true });
      return null;
    }
    return this.Shown(caption, now);
  }

  /** a queued caption that is due now (call every step) */
  Update(now: number): Caption | null {
    if (this.queue.length === 0) return null;
    // stale ones are dropped (the moment has passed)
    this.queue = this.queue.filter((q) => now - q.due < QUEUE_PATIENCE);
    const i = this.queue.findIndex((q) => q.due <= now);
    if (i < 0) return null;
    const { caption } = this.queue[i];
    // a bigger line is still being read: wait for it
    if (this.showing && now < this.showing.until && this.showing.priority > caption.priority) return null;
    this.queue.splice(i, 1);
    return this.Shown(caption, now);
  }

  /** the caption was taken off screen early (pause, replay) */
  Interrupt(now: number): void {
    if (this.showing) this.lastCaptionEnd = now;
    this.showing = null;
  }

  protected Shown(caption: Caption, now: number): Caption {
    this.showing = { priority: caption.priority, shownAt: now, until: now + caption.duration_ms };
    this.lastCaptionEnd = now + caption.duration_ms;
    return caption;
  }

  protected Allowed(m: MatchMoment, priority: number, now: number): boolean {
    const showing = this.showing && now < this.showing.until ? this.showing : null;
    if (showing) {
      if (priority < showing.priority) return false;
      // same priority: let the current line be read first (big moments always get through)
      if (priority === showing.priority && priority < 3 && now - showing.shownAt < 1800) return false;
    }
    if (priority <= 1) {
      if (now - this.lastCaptionEnd < SMALL_TALK_GAP) return false;
      const chance = CHATTINESS[m.type] ?? 1;
      if (this.random() > chance) return false;
    } else {
      const chance = CHATTINESS[m.type];
      if (chance !== undefined && this.random() > chance) return false;
    }
    return true;
  }

  protected OnCooldown(family: string, now: number): boolean {
    const cooldown = COOLDOWN[family] ?? COOLDOWN[family.split('.')[0]];
    if (!cooldown) return false;
    const last = this.lastByFamily.get(family);
    return last !== undefined && now - last < cooldown;
  }

  /** the bank for a moment (null: nothing to say) */
  protected Build(m: MatchMoment): { key: string; family: string; vars?: Record<string, string>; tag?: string; duration_ms?: number } | null {
    const now = m.time_ms;
    const q = m.quality ?? 0.5;
    let key: string;
    let family: string = m.type;
    let tag: string | undefined;
    let duration_ms: number | undefined;
    const vars: Record<string, string> = {};
    switch (m.type) {
      case 'kickoff':
        key = `kickoff.${m.detail ?? 'restart'}`;
        if (!LINES[key]) return null;
        family = key;
        if (m.detail === 'restart' && this.random() < 0.6) return null;
        break;
      case 'attack':
        key = m.detail === 'counter' ? 'attack.counter' : 'attack';
        family = key;
        break;
      case 'boxentry':
        key = 'boxentry';
        break;
      case 'shot':
        // plain shots off target are left to their outcome
        if (m.header) key = 'shot.header';
        else if ((m.distance ?? 0) > 25) key = 'shot.long';
        else if (m.detail === 'on' || m.detail === 'close' || q > 0.55) key = 'shot';
        else return null;
        vars.n = String(Math.round(m.distance ?? 0));
        duration_ms = 1700;
        break;
      case 'save':
        key = q > 0.62 || (m.detail === 'parry' && (m.distance ?? 99) < 12) ? 'save.big' : m.detail === 'catch' ? 'save.catch' : 'save.parry';
        break;
      case 'block':
        key = 'block';
        break;
      case 'nearmiss':
        key = q > 0.65 && this.random() < 0.7 ? 'nearmiss.big' : m.detail === 'over' ? 'nearmiss.over' : 'nearmiss.wide';
        family = 'nearmiss';
        break;
      case 'miss':
        if (q > 0.62) key = 'miss.big';
        else if ((m.distance ?? 0) > 25 && this.random() < 0.6) key = 'miss.long';
        else key = m.detail === 'over' ? 'miss.over' : 'miss.wide';
        family = 'miss';
        break;
      case 'woodwork':
        key = m.detail === 'bar' ? 'woodwork.bar' : 'woodwork.post';
        break;
      case 'goal':
        key = this.GoalKey(m);
        vars.n = key === 'goal.many' ? String(m.goal?.scorerGoals ?? 4) : String(Math.round(m.distance ?? 0));
        tag = 'GOAL';
        duration_ms = 2900;
        break;
      case 'owngoal':
        key = 'owngoal';
        tag = 'OWN GOAL';
        duration_ms = 2900;
        break;
      case 'foul':
        if (m.detail === 'card') return null; // the card line says it
        key = m.dangerous ? 'foul.dangerous' : 'foul';
        family = 'foul';
        break;
      case 'advantage':
        key = 'advantage';
        break;
      case 'yellow':
        key = 'yellow';
        break;
      case 'secondyellow':
        key = 'secondyellow';
        break;
      case 'red':
        key = 'red';
        break;
      case 'penalty':
        key = 'penalty';
        tag = 'PENALTY';
        break;
      case 'corner':
        key = 'corner';
        break;
      case 'offside':
        key = 'offside';
        break;
      case 'tackle':
        key = m.detail === 'sliding' ? 'tackle.sliding' : 'tackle';
        family = 'tackle';
        break;
      case 'halftime': {
        const [h, a] = m.score;
        key = h + a === 0 ? 'halftime.goalless' : h === a ? 'halftime.draw' : 'halftime.lead';
        tag = 'HT';
        // the second half kicks off five seconds after the whistle
        duration_ms = 4800;
        break;
      }
      case 'fulltime': {
        const [h, a] = m.score;
        if (h === a) key = h === 0 ? 'fulltime.goalless' : 'fulltime.draw';
        else {
          const winner = h > a ? 0 : 1;
          const margin = Math.abs(h - a);
          if (this.maxDeficit[winner] >= 1) key = 'fulltime.comeback';
          else if (margin >= 3) key = 'fulltime.bigwin';
          else if (margin === 1 && this.random() < 0.5) key = 'fulltime.narrow';
          else key = 'fulltime.win';
        }
        tag = 'FT';
        duration_ms = 7000;
        break;
      }
      case 'calm':
        key = 'calm';
        break;
      case 'timecheck':
        key = `timecheck.${m.detail}`;
        if (!LINES[key]) return null;
        family = key;
        break;
      default:
        return null;
    }
    if (this.OnCooldown(family, now)) return null;
    return { key, family, vars, tag, duration_ms };
  }

  protected GoalKey(m: MatchMoment): string {
    const g = m.goal;
    if (!g) return 'goal.generic';
    if (g.scorerGoals === 3) return 'goal.hattrick';
    if (g.scorerGoals >= 4) return 'goal.many';
    if (g.setPiece === 'penalty') return 'goal.penalty';
    if (g.offWoodwork) return 'goal.woodwork';
    if (g.longRange) return 'goal.longrange';
    if (g.header) return 'goal.header';
    if (g.setPiece === 'freekick' && this.random() < 0.7) return 'goal.freekick';
    if (g.setPiece === 'corner' && this.random() < 0.7) return 'goal.corner';
    return 'goal.generic';
  }

  /** the second line of a goal: what it means for the game */
  protected QueueGoalContext(m: MatchMoment): void {
    const g = m.goal;
    let key: string | null = null;
    if (m.type === 'owngoal') key = 'owngoal.ctx';
    else if (g) {
      if (g.late && g.goAhead) key = 'goal.ctx.latewinner';
      else if (g.late && g.equaliser) key = 'goal.ctx.lateequaliser';
      else if (g.comeback && !g.equaliser) key = 'goal.ctx.comeback';
      else if (g.equaliser) key = 'goal.ctx.equaliser';
      else if (g.firstGoal) key = 'goal.ctx.opener';
      else if (g.goAhead) key = 'goal.ctx.goahead';
      else if (g.consolation) key = 'goal.ctx.consolation';
      else if (g.scorerGoals === 2 && this.random() < 0.6) key = 'goal.ctx.brace';
      else if (g.extendsLead) key = 'goal.ctx.extend';
      // the user's own player, or a nice assist, when the scoreline says nothing special
      const generic = key === 'goal.ctx.goahead' || key === 'goal.ctx.extend' || key === 'goal.ctx.opener' || key === null;
      if (generic && this.heroID !== undefined && m.playerID === this.heroID && this.random() < 0.7) key = 'goal.ctx.hero';
      else if (generic && g.assistID !== undefined && this.names.Player(g.assistID) && this.random() < 0.45) key = 'goal.ctx.assist';
    }
    if (!key) return;
    const caption = this.MakeCaption(key, m, 4, {});
    if (!caption) return;
    caption.duration_ms = Math.min(caption.duration_ms, 3200);
    this.queue.push({ due: m.time_ms + GOAL_CONTEXT_DELAY, caption, dropOnMoment: false });
  }

  /** picks a line of the bank (not one of its last few, nor a recent text) and fills it in */
  protected MakeCaption(key: string, m: MatchMoment, priority: number, extra: Record<string, string> = {}): Caption | null {
    const bank = LINES[key];
    if (!bank || bank.length === 0) return null;
    const vars = this.Vars(m, extra);
    // lines naming someone we cannot name are left out
    let candidates = bank.map((line, i) => ({ line, i })).filter(({ line }) => (!line.includes('{p}') || vars.p) && (!line.includes('{o}') || vars.o));
    if (candidates.length === 0) {
      candidates = bank.map((line, i) => ({ line, i }));
      vars.p ||= `the ${vars.t} player`;
      vars.o ||= vars.t === vars.home ? `the ${vars.away} defence` : `the ${vars.home} defence`;
    }
    const recent = this.recentByKey.get(key) ?? [];
    const memory = Math.min(4, Math.max(0, bank.length - 2));
    let pool = candidates.filter(({ i }) => !recent.slice(-memory).includes(i));
    if (pool.length === 0) pool = candidates;
    const fresh = pool.filter(({ line }) => !this.recentTexts.includes(this.Fill(line, vars)));
    if (fresh.length > 0) pool = fresh;
    const pick = pool[Math.floor(this.random() * pool.length) % pool.length];
    recent.push(pick.i);
    if (recent.length > 8) recent.shift();
    this.recentByKey.set(key, recent);
    const text = Capitalize(this.Fill(pick.line, vars));
    this.recentTexts.push(text);
    if (this.recentTexts.length > 12) this.recentTexts.shift();

    const kind: CaptionKind =
      m.type === 'goal' || m.type === 'owngoal'
        ? 'goal'
        : m.type === 'yellow'
          ? 'yellow'
          : m.type === 'red' || m.type === 'secondyellow'
            ? 'red'
            : m.type === 'halftime' || m.type === 'fulltime'
              ? 'summary'
              : priority >= 2 && ['shot', 'save', 'block', 'nearmiss', 'miss', 'woodwork', 'penalty'].includes(m.type)
                ? 'chance'
                : 'info';
    const speak = (priority >= 3 && key !== 'kickoff.restart') || key === 'shot.long' || key === 'miss.big';
    return {
      text,
      speech: SpeechText(text),
      priority,
      duration_ms: Math.min(6500, Math.max(2600, 1400 + text.length * 55)),
      kind,
      speak,
      key,
    };
  }

  protected Vars(m: MatchMoment, extra: Record<string, string>): Record<string, string> {
    const team = m.teamID;
    const other: 0 | 1 = team === 0 ? 1 : 0;
    const [h, a] = m.score;
    const home = this.names.Team(0);
    const away = this.names.Team(1);
    const vars: Record<string, string> = {
      p: this.names.Player(m.playerID),
      o: this.names.Player(m.otherID),
      t: this.names.Team(team),
      opp: this.names.Team(other),
      home,
      away,
      score: `${h}-${a}`,
      tscore: team === 0 ? `${h}-${a}` : `${a}-${h}`,
      min: Ordinal(Math.max(1, m.minute)),
      lead: h >= a ? home : away,
      trail: h >= a ? away : home,
      n: '',
      ...extra,
    };
    return vars;
  }

  protected Fill(line: string, vars: Record<string, string>): string {
    return line.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? vars[name] : match));
  }
}
