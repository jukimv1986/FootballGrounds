// Commentary captions: line selection, templates and rate limiting (src/app/atmosphere/
// commentator.ts, lines.ts), driven with hand-made match moments.

import { describe, expect, it } from 'vitest';
import { Commentator, SpeechText, type Caption, type CommentaryNames } from '../src/app/atmosphere/commentator';
import { LINES, Ordinal, SpokenTeamName } from '../src/app/atmosphere/lines';
import type { GoalContext, MatchMoment } from '../src/app/atmosphere/matchwatcher';
import { Mulberry32 } from '../src/app/atmosphere/dsp';

const names: CommentaryNames = {
  Player: (id) => ({ 9: 'Striker', 101: 'Keeper', 105: 'Stopper', 7: 'Winger', 4: 'Fullback', 8: 'Playmaker' })[id ?? -1] ?? '',
  Team: (t) => (t === 0 ? 'Ravensbury' : 'Northmoor'),
};

function moment(type: MatchMoment['type'], teamID: 0 | 1, time_ms: number, extra: Partial<MatchMoment> = {}): MatchMoment {
  return { type, teamID, time_ms, minute: 30, score: [0, 0], ...extra };
}

function goalContext(extra: Partial<GoalContext>): GoalContext {
  return {
    before: [0, 0],
    scorerGoals: 1,
    firstGoal: false,
    equaliser: false,
    goAhead: false,
    extendsLead: false,
    consolation: false,
    comeback: false,
    late: false,
    longRange: false,
    header: false,
    offWoodwork: false,
    ...extra,
  };
}

function make(seed = 1, heroID?: number): Commentator {
  return new Commentator(names, { random: Mulberry32(seed), heroID });
}

/** the goal line and its context line (shown ~3 s later) */
function goalLines(c: Commentator, m: MatchMoment): [Caption | null, Caption | null] {
  const first = c.OnMoment(m);
  let second: Caption | null = null;
  for (let t = m.time_ms; t < m.time_ms + 5000 && !second; t += 10) second = c.Update(t);
  return [first, second];
}

describe('line bank', () => {
  it('only uses known placeholders, no player pronouns, and stays caption-sized', () => {
    const known = new Set(['p', 'o', 't', 'opp', 'home', 'away', 'score', 'tscore', 'min', 'lead', 'trail', 'n']);
    let total = 0;
    for (const [key, lines] of Object.entries(LINES)) {
      expect(lines.length, key).toBeGreaterThanOrEqual(2);
      expect(new Set(lines).size, `${key} has duplicates`).toBe(lines.length);
      for (const line of lines) {
        total++;
        for (const [, name] of line.matchAll(/\{(\w+)\}/g)) expect(known.has(name), `${key}: {${name}}`).toBe(true);
        expect(line, key).not.toMatch(/\b(he|him|his|she|her|hers)\b/i);
        expect(line.length, line).toBeLessThanOrEqual(96);
      }
    }
    expect(total).toBeGreaterThan(250);
  });

  it('formats minutes, team names and speech', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 45, 90, 101].map(Ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '45th', '90th', '101st']);
    expect(SpokenTeamName('1. FC Silberbach')).toBe('Silberbach');
    expect(SpokenTeamName('Villaserena CF')).toBe('Villaserena');
    expect(SpokenTeamName('SC Lindewaard')).toBe('Lindewaard');
    expect(SpokenTeamName('Ravensbury Athletic')).toBe('Ravensbury Athletic');
    expect(SpokenTeamName('FC')).toBe('FC');
    expect(SpeechText("GOAL! Striker scores! It's 2-0.")).toBe("Goal! Striker scores! It's 2 nil.");
    expect(SpeechText('HAT-TRICK! How has Keeper kept that out?!')).toBe('Hat-trick! How has Keeper kept that out?');
  });
});

describe('commentator: goals', () => {
  it('names the scorer, then puts the goal in context', () => {
    const c = make();
    const [first, second] = goalLines(c, moment('goal', 0, 10000, { playerID: 9, score: [1, 0], goal: goalContext({ firstGoal: true, goAhead: true }) }));
    expect(first?.text).toContain('Striker');
    expect(first?.tag).toBe('GOAL');
    expect(first?.kind).toBe('goal');
    expect(first?.speak).toBe(true);
    expect(second?.key).toBe('goal.ctx.opener');
  });

  it('picks the most telling line for each kind of goal', () => {
    const cases: [Partial<GoalContext>, Partial<MatchMoment>, string, string | null][] = [
      [{ equaliser: true }, { score: [1, 1] }, 'goal.generic', 'goal.ctx.equaliser'],
      [{ late: true, goAhead: true }, { score: [2, 1], minute: 89 }, 'goal.generic', 'goal.ctx.latewinner'],
      [{ late: true, equaliser: true }, { score: [2, 2], minute: 90 }, 'goal.generic', 'goal.ctx.lateequaliser'],
      [{ comeback: true, goAhead: true }, { score: [3, 2] }, 'goal.generic', 'goal.ctx.comeback'],
      [{ scorerGoals: 3, extendsLead: true }, { score: [3, 0] }, 'goal.hattrick', 'goal.ctx.extend'],
      [{ setPiece: 'penalty', consolation: true }, { score: [1, 3] }, 'goal.penalty', 'goal.ctx.consolation'],
      [{ longRange: true, extendsLead: true }, { score: [2, 0], distance: 31 }, 'goal.longrange', 'goal.ctx.extend'],
      [{ header: true, equaliser: true }, { score: [1, 1] }, 'goal.header', 'goal.ctx.equaliser'],
      [{ offWoodwork: true, equaliser: true }, { score: [1, 1] }, 'goal.woodwork', 'goal.ctx.equaliser'],
    ];
    let t = 10000;
    for (const [ctx, extra, key, contextKey] of cases) {
      const c = make(3);
      t += 60000;
      const [first, second] = goalLines(c, moment('goal', 0, t, { playerID: 9, goal: goalContext(ctx), ...extra }));
      expect(first?.key, JSON.stringify(ctx)).toBe(key);
      expect(second?.key ?? null, JSON.stringify(ctx)).toBe(contextKey);
    }
    // the long-range line says how far
    const c = make(4);
    const long = c.OnMoment(moment('goal', 0, 5000, { playerID: 9, distance: 31.4, goal: goalContext({ longRange: true }) }));
    if (long?.text.includes('metres')) expect(long.text).toContain('31');
  });

  it('commentates own goals from the side that benefits', () => {
    const c = make();
    const [first, second] = goalLines(c, moment('owngoal', 1, 10000, { playerID: 4, score: [0, 1], goal: goalContext({ firstGoal: true, goAhead: true }) }));
    expect(first?.key).toBe('owngoal');
    expect(first?.tag).toBe('OWN GOAL');
    expect(first?.text).toContain('Fullback');
    expect(second?.key).toBe('owngoal.ctx');
  });

  it("gives the user's own player a moment of glory", () => {
    let hero = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const c = make(seed, 9);
      const [, second] = goalLines(c, moment('goal', 0, 10000, { playerID: 9, score: [2, 0], goal: goalContext({ extendsLead: true }) }));
      if (second?.key === 'goal.ctx.hero') {
        hero++;
        expect(second.text).toContain('Striker');
      }
    }
    expect(hero).toBeGreaterThan(3);
  });
});

describe('commentator: variety and pacing', () => {
  it('never repeats a line straight away', () => {
    const c = make(7);
    const texts: string[] = [];
    for (let i = 0; i < 40; i++) {
      const caption = c.OnMoment(moment('yellow', 1, 10000 + i * 20000, { playerID: 105 }));
      expect(caption).not.toBeNull();
      texts.push(caption!.text);
    }
    for (let i = 1; i < texts.length; i++) expect(texts[i]).not.toBe(texts[i - 1]);
    // the last few of the bank are held back
    for (let i = 3; i < texts.length; i++) expect(texts.slice(i - 3, i)).not.toContain(texts[i]);
    expect(new Set(texts).size).toBe(LINES.yellow.length);
  });

  it('does not let small moments talk over big ones', () => {
    const c = make(2);
    const red = c.OnMoment(moment('red', 1, 10000, { playerID: 105 }));
    expect(red?.kind).toBe('red');
    expect(c.OnMoment(moment('corner', 0, 11000))).toBeNull();
    expect(c.OnMoment(moment('tackle', 0, 11500, { playerID: 7 }))).toBeNull();
    // a goal always gets through
    expect(c.OnMoment(moment('goal', 0, 12000, { playerID: 9, goal: goalContext({ goAhead: true }) }))?.kind).toBe('goal');
  });

  it('keeps small talk for quiet spells, with cooldowns', () => {
    const c = make(5);
    expect(c.OnMoment(moment('corner', 0, 10000))).not.toBeNull();
    // right after another caption: no colour
    let said = 0;
    for (let i = 0; i < 20; i++) if (c.OnMoment(moment('calm', 0, 12000 + i * 10))) said++;
    expect(said).toBe(0);
    // after a quiet spell it may speak, then not again for a while
    for (let i = 0; i < 20; i++) if (c.OnMoment(moment('calm', 0, 40000 + i * 1000))) said++;
    expect(said).toBe(1);
  });

  it("lets a shot's outcome replace the shot line before it shows", () => {
    const c = make(1);
    expect(c.OnMoment(moment('shot', 0, 10000, { playerID: 9, detail: 'on', distance: 16, quality: 0.7 }))).toBeNull();
    const save = c.OnMoment(moment('save', 0, 10450, { playerID: 9, otherID: 101, detail: 'parry', distance: 16, quality: 0.7 }));
    expect(save?.key).toBe('save.big');
    expect(save?.text).toMatch(/Keeper/);
    for (let t = 10450; t < 12000; t += 10) expect(c.Update(t)).toBeNull();

    // a shot nobody touches shows after a moment
    const c2 = make(1);
    c2.OnMoment(moment('shot', 0, 10000, { playerID: 9, detail: 'on', distance: 16, quality: 0.7 }));
    let shown: Caption | null = null;
    for (let t = 10000; t < 11000 && !shown; t += 10) shown = c2.Update(t);
    expect(shown?.key).toBe('shot');
    // long-range efforts are announced at once
    const c3 = make(1);
    expect(c3.OnMoment(moment('shot', 0, 10000, { playerID: 9, detail: 'close', distance: 32, quality: 0.3 }))?.key).toBe('shot.long');
    // wild shots are left to their outcome
    expect(make(1).OnMoment(moment('shot', 0, 10000, { playerID: 9, detail: 'off', distance: 20, quality: 0.2 }))).toBeNull();
  });

  it('lets a line that just appeared be read before the next one', () => {
    const c = make(1);
    expect(c.OnMoment(moment('corner', 0, 10000))?.key).toBe('corner');
    // a save 300 ms later waits until the corner line has been up for a moment
    expect(c.OnMoment(moment('save', 1, 10300, { playerID: 8, otherID: 101, detail: 'catch', quality: 0.3 }))).toBeNull();
    expect(c.Update(10800)).toBeNull();
    expect(c.Update(10900)?.key).toBe('save.catch');
    // goals never wait
    const c2 = make(1);
    c2.OnMoment(moment('corner', 0, 10000));
    expect(c2.OnMoment(moment('goal', 0, 10200, { playerID: 9, goal: goalContext({ goAhead: true }) }))?.kind).toBe('goal');
  });

  it('skips lines naming people it cannot name', () => {
    const c = make(9);
    for (let i = 0; i < 12; i++) {
      const caption = c.OnMoment(moment('nearmiss', 0, 10000 + i * 20000, { playerID: 999, detail: 'wide', quality: 0.5 }));
      expect(caption?.text).not.toMatch(/\{|undefined|^\s/);
      expect(caption?.text).not.toContain('  ');
    }
  });

  it('says nothing for a foul that brings a card (the card line does), and handles second yellows', () => {
    const c = make(1);
    expect(c.OnMoment(moment('foul', 0, 10000, { playerID: 105, detail: 'card', quality: 2 }))).toBeNull();
    const second = c.OnMoment(moment('secondyellow', 1, 10010, { playerID: 105 }));
    expect(second?.kind).toBe('red');
    expect(second?.text).toContain('Stopper');
  });
});

describe('commentator: summaries and set pieces', () => {
  it('sums up half time and full time', () => {
    const at = (type: 'halftime' | 'fulltime', score: [number, number], seed = 1) => make(seed).OnMoment(moment(type, 0, 100000, { score }));
    expect(at('halftime', [0, 0])?.key).toBe('halftime.goalless');
    expect(at('halftime', [1, 1])?.key).toBe('halftime.draw');
    const lead = at('halftime', [0, 2]);
    expect(lead?.key).toBe('halftime.lead');
    expect(lead?.tag).toBe('HT');
    if (lead?.text.includes('lead') || lead?.text.includes('front')) expect(lead.text).toContain('Northmoor');
    expect(at('fulltime', [0, 0])?.key).toBe('fulltime.goalless');
    expect(at('fulltime', [2, 2])?.key).toBe('fulltime.draw');
    expect(at('fulltime', [4, 0])?.key).toBe('fulltime.bigwin');
    expect(at('fulltime', [2, 1])?.key).toMatch(/^fulltime\.(win|narrow)$/);
    const ft = at('fulltime', [3, 1]);
    expect(ft?.tag).toBe('FT');
    expect(ft?.speak).toBe(true);

    // a win from behind
    const c = make(2);
    c.OnMoment(moment('goal', 1, 10000, { playerID: 8, score: [0, 1], goal: goalContext({ firstGoal: true, goAhead: true }) }));
    expect(c.OnMoment(moment('fulltime', 0, 400000, { score: [2, 1] }))?.key).toBe('fulltime.comeback');
  });

  it('announces kick-offs, penalties, corners and time checks', () => {
    const c = make(1);
    const start = c.OnMoment(moment('kickoff', 0, 2000, { detail: 'start' }));
    expect(start?.key).toBe('kickoff.start');
    expect(start?.text).not.toMatch(/\{/);
    const scenario = make(1).OnMoment(moment('kickoff', 0, 2000, { detail: 'scenario', minute: 80, score: [0, 1] }));
    expect(scenario?.key).toBe('kickoff.scenario');
    const penalty = c.OnMoment(moment('penalty', 1, 20000, { playerID: 4 }));
    expect(penalty?.tag).toBe('PENALTY');
    expect(penalty?.priority).toBe(4);
    expect(make(1).OnMoment(moment('timecheck', 0, 20000, { detail: '85', score: [1, 1] }))?.key).toBe('timecheck.85');
    expect(make(1).OnMoment(moment('timecheck', 0, 20000, { detail: '12' }))).toBeNull();
  });
});
