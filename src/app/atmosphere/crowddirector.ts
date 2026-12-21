// What the crowd does about each match moment (matchwatcher.ts), played through a CrowdOutput
// (crowdmixer.ts). The stadium is the home team's: its fans roar for home goals and big home
// chances, groan at home misses, applaud their keeper's saves (and, more politely, good saves
// against them), whistle and boo decisions against their side, cheer cards for the visitors, sing
// in calm spells and after home goals, and go quiet when the visitors score (whose small away end
// celebrates off to one side, duller and further away). The tension bed follows the danger of the
// current attack: full for a home attack, half for an away one (nervous murmurs).

import type { CrowdSoundKind } from './crowdsounds';
import type { CrowdOutput, PlayOptions } from './crowdmixer';
import type { MatchMoment } from './matchwatcher';

const HOME = 0;

/** minimum time between two reactions of the same kind (ms of match time) */
const KIND_COOLDOWN: Partial<Record<CrowdSoundKind, number>> = {
  cheer: 2500,
  ooh: 1500,
  groan: 2000,
  applause: 2500,
  whistles: 2000,
  boo: 3000,
};

export interface CrowdDirectorOptions {
  /** random source (tests) */
  random?: () => number;
}

export class CrowdDirector {
  protected out: CrowdOutput;
  protected random: () => number;
  protected now = 0;
  protected lastPlayed = new Map<CrowdSoundKind, number>();
  /** big moments block lesser reactions until then */
  protected busyUntil = 0;
  protected busyLevel = 0;
  /** chants: next allowed / a celebration chant scheduled at */
  protected chantAllowedAt = 20000;
  protected chantAt: { time: number; gain: number } | null = null;
  /** home fans subdued (after an away goal) until */
  protected subduedUntil = 0;
  protected score: [number, number] = [0, 0];
  protected ended = false;
  /** a log of what was triggered (tests, debugging) */
  readonly log: { time_ms: number; kind: CrowdSoundKind | 'chant'; gain: number; reason: string }[] = [];

  constructor(out: CrowdOutput, options: CrowdDirectorOptions = {}) {
    this.out = out;
    this.random = options.random ?? Math.random;
  }

  /** a reaction now (or after delay_s), unless the same kind just played or a bigger moment is on */
  protected React(kind: CrowdSoundKind, gain: number, reason: string, options: Omit<PlayOptions, 'gain'> = {}, priority = 1): boolean {
    if (gain <= 0.02) return false;
    if (priority < this.busyLevel && this.now < this.busyUntil) return false;
    const last = this.lastPlayed.get(kind);
    const cooldown = KIND_COOLDOWN[kind] ?? 0;
    if (last !== undefined && this.now - last < cooldown && priority < 3) return false;
    const played = this.out.Play(kind, { gain, ...options });
    if (played) {
      this.lastPlayed.set(kind, this.now);
      // (a match triggers a few hundred at most)
      this.log.push({ time_ms: this.now, kind, gain, reason });
    }
    return played;
  }

  /** a big moment: lesser reactions are skipped for a while */
  protected Busy(ms: number, level: number): void {
    this.busyUntil = this.now + ms;
    this.busyLevel = level;
  }

  protected Chant(gain: number, reason: string): void {
    if (this.out.StartChant(gain)) {
      this.chantAllowedAt = this.now + 35000 + this.random() * 30000;
      this.log.push({ time_ms: this.now, kind: 'chant', gain, reason });
    }
  }

  protected StopChant(): void {
    if (this.out.IsChanting()) this.out.StopChant(1);
    this.chantAt = null;
  }

  /** every step: the tension bed and scheduled chants */
  Update(now_ms: number, danger: { teamID: 0 | 1; level: number }): void {
    this.now = now_ms;
    if (this.ended) {
      this.out.SetTension(0);
      return;
    }
    const level = danger.teamID === HOME ? danger.level : danger.level * 0.5;
    this.out.SetTension(level);
    // a real attack drowns the singing
    if (level > 0.55 && this.out.IsChanting()) this.out.StopChant(1.5);
    if (this.chantAt && now_ms >= this.chantAt.time) {
      const { gain } = this.chantAt;
      this.chantAt = null;
      if (level < 0.5) this.Chant(gain, 'celebration');
    }
  }

  OnMoment(m: MatchMoment): void {
    this.now = m.time_ms;
    this.score = m.score;
    const home = m.teamID === HOME;
    const q = m.quality ?? 0.5;
    switch (m.type) {
      case 'kickoff':
        if (m.detail === 'start' || m.detail === 'scenario') {
          this.React('applause', 0.75, 'kick-off');
          this.React('cheer', 0.55, 'kick-off', { delay: 0.2 });
          this.chantAllowedAt = this.now + 25000;
        } else if (m.detail === 'second') {
          this.React('applause', 0.6, 'second half');
        }
        break;

      case 'goal':
      case 'owngoal': {
        this.StopChant();
        if (home) {
          const big = m.goal && (m.goal.late || m.goal.comeback || m.goal.equaliser || m.goal.goAhead) ? 1 : 0.9;
          this.out.Hush(0.3);
          this.React('roar', big, 'home goal', { rate: 0.98 + this.random() * 0.05 }, 3);
          this.React('applause', 0.7, 'home goal', { delay: 2.2 }, 3);
          this.React('cheer', 0.6, 'home goal', { delay: 4.2 }, 3);
          this.Busy(7000, 3);
          this.chantAt = { time: this.now + 9000, gain: 0.9 };
        } else {
          // the away end celebrates, the home end deflates and goes quiet
          this.out.Hush(0.6);
          this.React('roar', 0.42, 'away goal', { distant: true }, 3);
          this.React('groan', 0.55, 'away goal', { delay: 0.35 }, 3);
          this.Busy(6000, 3);
          this.subduedUntil = this.now + 45000;
          this.chantAllowedAt = Math.max(this.chantAllowedAt, this.now + 40000);
        }
        break;
      }

      case 'save':
        if (home) {
          // the home side's effort is kept out
          this.React('ooh', 0.7 + 0.3 * q, 'home shot saved', {}, 2);
          this.React('applause', 0.3, 'good save (sporting)', { delay: 1.4 });
        } else {
          this.React('applause', 0.55 + 0.35 * q, 'home keeper save', {}, 2);
          this.React('cheer', 0.35 + 0.3 * q, 'home keeper save', { delay: 0.1 }, 2);
        }
        this.Busy(1500, 2);
        break;

      case 'woodwork':
        if (home) {
          this.React('ooh', 1, 'home woodwork', { rate: 1.02 }, 2);
          this.React('groan', 0.5, 'home woodwork', { delay: 1.1 }, 2);
        } else {
          this.React('ooh', 0.55, 'away woodwork (relief)', {}, 2);
          this.React('applause', 0.25, 'away woodwork (relief)', { delay: 1.2 });
        }
        this.Busy(2500, 2);
        break;

      case 'nearmiss':
        if (home) this.React('ooh', 0.6 + 0.4 * q, 'home near miss', {}, 2);
        else this.React('ooh', 0.3 + 0.2 * q, 'away near miss', {}, 2);
        this.Busy(1500, 2);
        break;

      case 'miss':
        if (home) this.React('groan', 0.35 + 0.55 * q, q > 0.6 ? 'big home chance missed' : 'home miss', {}, 2);
        else if (q > 0.5) this.React('cheer', 0.25, 'away miss (relief)');
        break;

      case 'block':
        if (!home) this.React('cheer', 0.4, 'home block');
        else this.React('groan', 0.3, 'home shot blocked');
        break;

      case 'shot':
        // the outcome follows within a second; a long-range strike gets a gasp of anticipation
        if (home && (m.distance ?? 0) > 25 && (m.detail === 'on' || m.detail === 'close')) this.React('ooh', 0.35, 'long range');
        break;

      case 'penalty':
        this.StopChant();
        if (home) this.React('roar', 0.7, 'home penalty', {}, 2);
        else {
          this.React('whistles', 1, 'penalty against home', {}, 2);
          this.React('boo', 0.7, 'penalty against home', { delay: 0.3 }, 2);
        }
        this.Busy(3000, 2);
        break;

      case 'foul':
        if (m.detail === 'card') break; // the card reaction follows
        if (home) this.React('boo', 0.4, 'foul on a home player');
        else this.React('whistles', 0.5, 'foul given against home');
        break;

      case 'yellow':
        if (home) {
          this.React('whistles', 0.75, 'yellow for home', {}, 2);
          this.React('boo', 0.4, 'yellow for home', { delay: 0.4 });
        } else {
          this.React('cheer', 0.5, 'yellow for away', {}, 2);
          this.React('applause', 0.3, 'yellow for away', { delay: 0.5 });
        }
        break;

      case 'secondyellow':
      case 'red':
        if (home) {
          this.React('whistles', 1, 'red for home', {}, 3);
          this.React('boo', 0.85, 'red for home', { delay: 0.3 }, 3);
        } else {
          this.React('roar', 0.55, 'red for away', {}, 3);
          this.React('applause', 0.5, 'red for away', { delay: 1 }, 3);
        }
        this.Busy(3000, 3);
        break;

      case 'offside':
        if (home) this.React('groan', 0.3, 'home offside');
        else this.React('cheer', 0.3, 'away offside');
        break;

      case 'corner':
        if (home) this.React('cheer', 0.4, 'home corner');
        break;

      case 'tackle':
        if (home) this.React('cheer', m.detail === 'sliding' ? 0.4 : 0.3, 'home tackle');
        break;

      case 'boxentry':
      case 'attack':
        // the tension bed carries attacks; a counter by the home side gets them on their feet
        if (home && m.detail === 'counter') this.React('cheer', 0.3, 'home counter');
        break;

      case 'halftime': {
        this.StopChant();
        const [h, a] = this.score;
        if (a - h >= 2) {
          this.React('whistles', 0.55, 'half time, home losing', {}, 3);
          this.React('boo', 0.45, 'half time, home losing', { delay: 0.5 }, 3);
        } else {
          this.React('applause', h > a ? 0.85 : 0.65, 'half time', {}, 3);
          if (h > a) this.React('cheer', 0.5, 'half time, home ahead', { delay: 0.4 }, 3);
        }
        this.Busy(4000, 3);
        break;
      }

      case 'fulltime': {
        this.StopChant();
        this.ended = true;
        const [h, a] = this.score;
        if (h > a) {
          this.React('roar', 0.75, 'full time, home win', {}, 3);
          this.React('applause', 0.9, 'full time, home win', { delay: 1.2 }, 3);
        } else if (h === a) {
          this.React('applause', 0.65, 'full time, draw', {}, 3);
        } else {
          this.React('whistles', 0.65, 'full time, home loss', {}, 3);
          this.React('boo', 0.55, 'full time, home loss', { delay: 0.4 }, 3);
          this.React('roar', 0.35, 'full time, away end', { distant: true, delay: 0.2 }, 3);
          this.React('applause', 0.3, 'full time, home loss', { delay: 2 }, 3);
        }
        break;
      }

      case 'calm': {
        const [h, a] = this.score;
        const losingBadly = a - h >= 2;
        if (this.now >= this.chantAllowedAt && this.now >= this.subduedUntil && !losingBadly && !this.out.IsChanting()) {
          this.Chant(h > a ? 0.8 : 0.65, 'calm spell');
        }
        break;
      }

      case 'timecheck':
        // late on with the home side chasing the game: the crowd urges them on
        if (m.detail === '85' || m.detail === 'stoppage') {
          const [h, a] = this.score;
          if (h <= a && a - h <= 1) this.React('applause', 0.45, 'urging the home side on');
        }
        break;

      default:
        break;
    }
  }
}
