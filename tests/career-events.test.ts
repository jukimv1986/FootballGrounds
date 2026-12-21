// Narrative events: the catalogue is valid in every life stage, the engine keeps long careers
// varied (fading repeats, theme cool-downs, one-offs, text variants, remembered choices), the
// variety targets hold over a whole simulated career, and saves from before the update still load.
import { beforeAll, describe, expect, it } from 'vitest';
import { autoPlay } from '../src/career/core/autoplay';
import { newCareer } from '../src/career/core/career';
import { agentOptions, hireAgent } from '../src/career/core/contracts';
import { dayOf } from '../src/career/core/dates';
import { EVENT_DEFS } from '../src/career/core/eventdefs';
import { DEFAULT_GAP, choiceAvailable, eventDef, freshness, pendingEvent, queueEvent, recall, remember, resolveEvent, rollEvents, seasonCount, type EventDef } from '../src/career/core/events';
import { addChild, startDating } from '../src/career/core/life';
import { Rng } from '../src/career/core/rng';
import { acceptSponsor } from '../src/career/core/social';
import { deserialize, serialize } from '../src/career/core/save';
import type { CareerState } from '../src/career/core/types';
import { defaultInput, loadTables } from './careerhelpers';
import { AREAS, STAGES, VARIETY_CAREERS, playCareer, varietyStats, type CareerRun } from './eventvariety';

const tables = loadTables();

const TAGS = new Set<string>(AREAS);
const CATEGORIES = new Set(['club', 'media', 'life', 'family', 'romance', 'health', 'career', 'national', 'money', 'social']);
const BAD_TEXT = /\{[a-zA-Z]+\}|undefined|NaN|\[object/;

// ----- states for every life stage

function youthState(): CareerState {
  return newCareer(defaultInput({ age: 16 }), { seed: 9101, db: tables });
}

/** a 25-year-old international with a partner, a toddler, an agent, an owned house and a past club */
function primeState(): CareerState {
  const s = newCareer(defaultInput({ age: 16, traits: ['leader', 'family'] }), { seed: 9202, db: tables });
  const rng = new Rng(5);
  s.user.born -= 365 * 9;
  s.user.squad = 'first';
  s.user.contract = { ...s.user.contract, kind: 'pro', wage: 15000, role: 'key', endSeason: s.season + 3 };
  s.user.rep = { local: 55, national: 60, world: 30 };
  s.user.followers = 250000;
  s.user.national = 'senior';
  s.life.money = 2_000_000;
  s.life.transport = 'bus';
  const p = startDating(s, rng);
  p.stage = 'married';
  p.affinity = 80;
  p.since = s.day - 900;
  const kid = addChild(s, 'Mia', 'daughter');
  kid.since = s.day - Math.round(4.5 * 365);
  hireAgent(s, agentOptions(s)[0]);
  acceptSponsor(s, { brand: 'Volta Energy', category: 'Energy drink', monthly: 4000, months: 12, duties: 1 });
  s.life.housing = { kind: 'house', owned: true, weekly: 0, since: s.day - 400 };
  s.life.properties.push({ kind: 'house', cityId: s.life.cityId, district: s.life.district, value: 900000, boughtDay: s.day - 400 });
  const other = s.world.clubs.find((c) => c.id !== s.user.clubId)!;
  s.user.history.push({ season: s.season - 1, clubId: other.id, clubName: other.name, leagueName: 'League', leaguePos: 5, squad: 'first', league: { ...s.user.totals }, cup: { ...s.user.totals }, continental: { ...s.user.totals }, youth: { ...s.user.totals }, international: { ...s.user.totals }, ovrStart: 60, ovrEnd: 70, wage: 9000, value: 1e6, trophies: [], awards: [] });
  for (const person of s.life.people) if (person.role === 'friend') person.affinity = 80;
  return s;
}

/** a 34-year-old in his farewell season */
function veteranState(): CareerState {
  const s = primeState();
  s.user.born -= 365 * 9;
  s.events.flags.retireAtSeasonEnd = s.season;
  s.user.contract.role = 'star';
  return s;
}

function cloneState(s: CareerState): CareerState {
  return deserialize(serialize(s));
}

function checkBounds(s: CareerState): void {
  const u = s.user;
  for (const v of [u.morale, u.energy, u.professionalism, u.fitness, u.form, u.sharpness, u.rep.local, u.rep.national, s.life.fatigueMental, ...Object.values(s.life.happiness)]) {
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(100);
  }
  expect(Number.isFinite(s.life.money)).toBe(true);
  expect(Number.isFinite(u.followers)).toBe(true);
  for (const p of s.life.people) expect(p.affinity).toBeGreaterThanOrEqual(0);
  for (const q of s.events.queue) expect(eventDef(q.defId), `queued follow-up ${q.defId}`).toBeDefined();
}

// ----- the catalogue

describe('event catalogue', () => {
  it('is broad, unique and well formed', () => {
    const ids = EVENT_DEFS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    // 63 original beats + at least 35 new ones
    expect(ids.length).toBeGreaterThanOrEqual(98);
    for (const d of EVENT_DEFS) {
      expect(CATEGORIES.has(d.category), d.id).toBe(true);
      expect(d.choices.length, `${d.id} choices`).toBeGreaterThanOrEqual(2);
      expect(d.choices.length, `${d.id} choices`).toBeLessThanOrEqual(4);
      expect(d.tags?.length, `${d.id} has themes`).toBeGreaterThan(0);
      for (const t of d.tags ?? []) expect(TAGS.has(t), `${d.id}: tag ${t}`).toBe(true);
      for (const c of d.choices) {
        expect(c.label.trim().length).toBeGreaterThan(1);
        expect(typeof c.apply).toBe('function');
      }
      if (d.trigger === 'queued') expect(d.weight, `${d.id}: queued events are not rolled`).toBeUndefined();
      if (d.cooldown !== undefined) expect(d.cooldown).toBeGreaterThan(0);
    }
  });

  const states: [string, () => CareerState][] = [
    ['youth', youthState],
    ['prime', primeState],
    ['veteran', veteranState],
  ];
  const exercised = new Set<string>();

  for (const [stage, make] of states) {
    it(`every event is valid for a ${stage} career: conditions, weights, texts and every choice`, () => {
      const base = make();
      const json = serialize(base);
      for (const def of EVENT_DEFS) {
        const s = deserialize(json);
        const eligible = def.condition ? def.condition(s) : true;
        expect(typeof eligible).toBe('boolean');
        if (def.weight && eligible) {
          const w = def.weight(s);
          expect(Number.isFinite(w), `${def.id} weight`).toBe(true);
          expect(w, `${def.id} weight`).toBeGreaterThanOrEqual(0);
          expect(w, `${def.id} weight`).toBeLessThanOrEqual(1);
        }
        const fresh = freshness(s, def);
        expect(fresh).toBeGreaterThan(0);
        const rng = new Rng(3);
        const prepared = def.prepare ? def.prepare(s, rng) : {};
        if (!prepared) continue;
        exercised.add(def.id);
        const ctx = { days: 20, injury: 'Calf strain', mate: 'Robin', mateId: -1, name: 'Robin', first: 'Robin', firm: 'Acme', amount: 50000, saving: 20000, debt: 4000, dog: 'Biscuit', short: 'Gran', where: 'Port City', ...prepared };
        // every text variant renders cleanly
        for (let v = 0; v < 4; v++) {
          const c = { ...ctx, v };
          const title = def.title(s, c);
          const text = def.text(s, c);
          expect(title.length, def.id).toBeGreaterThan(2);
          expect(text.length, def.id).toBeGreaterThan(20);
          expect(BAD_TEXT.test(title), `${def.id} title: ${title}`).toBe(false);
          expect(BAD_TEXT.test(text), `${def.id} text: ${text}`).toBe(false);
        }
        def.choices.forEach((choice, i) => {
          const t = deserialize(json);
          t.events.pending = { defId: def.id, day: t.day, ctx: { ...ctx, v: 0 } };
          const ok = choiceAvailable(t, choice, ctx);
          expect(ok === true || typeof ok === 'string').toBe(true);
          const out = resolveEvent(t, i, new Rng(i + 11));
          expect(typeof out).toBe('string');
          expect(out.length, `${def.id} #${i} outcome`).toBeGreaterThan(5);
          expect(BAD_TEXT.test(out), `${def.id} #${i}: ${out}`).toBe(false);
          expect(t.events.pending).toBeNull();
          expect(t.events.counts[def.id]).toBe(1);
          checkBounds(t);
        });
      }
    });
  }

  it('every event was exercised in at least one life stage', () => {
    const missing = EVENT_DEFS.filter((d) => !exercised.has(d.id)).map((d) => d.id);
    expect(missing).toEqual([]);
  });
});

// ----- the engine

describe('anti-repetition engine', () => {
  const def = (id: string): EventDef => eventDef(id)!;

  it('favours new beats, fades repeated ones and exempts routine beats', () => {
    const s = primeState();
    const d = def('fan_encounter');
    const fresh = freshness(s, d);
    expect(fresh).toBeGreaterThan(1);
    s.events.pending = { defId: d.id, day: s.day, ctx: {} };
    resolveEvent(s, 0, new Rng(1));
    expect(seasonCount(s, d.id)).toBe(1);
    expect(s.events.tagLog?.fans).toBe(s.day);
    s.day += DEFAULT_GAP;
    const once = freshness(s, d);
    expect(once).toBeLessThan(fresh * 0.3);
    s.events.pending = { defId: d.id, day: s.day, ctx: {} };
    resolveEvent(s, 0, new Rng(1));
    s.day += DEFAULT_GAP;
    // beyond its season quota an event is all but muted
    expect(freshness(s, d)).toBeLessThan(0.02);
    // a new season lifts the quota; the career-wide fade remains
    s.season += 1;
    s.day += 365;
    const nextSeason = freshness(s, d);
    expect(nextSeason).toBeGreaterThan(0.5);
    expect(nextSeason).toBeLessThan(1);
    // themes cool down: another fan event right after is damped
    const other = def('fans_at_gate');
    const before = freshness(s, other);
    s.events.tagLog!.fans = s.day;
    expect(freshness(s, other)).toBeLessThan(before * 0.5);
    // routine beats fire whenever due
    s.events.counts.birthday = 12;
    s.events.log.birthday = s.day - 1;
    expect(freshness(s, def('birthday'))).toBe(1);
  });

  it('never repeats one-off events, even when a follow-up is queued twice', () => {
    const s = primeState();
    queueEvent(s, 'scam_collapse', 0, { firm: 'Acme', amount: 1000 });
    queueEvent(s, 'scam_collapse', 5, { firm: 'Acme', amount: 1000 });
    expect(s.events.queue.filter((q) => q.defId === 'scam_collapse')).toHaveLength(1);
    expect(rollEvents(s, 'queued', new Rng(1))).toBe(true);
    expect(s.events.pending?.defId).toBe('scam_collapse');
    resolveEvent(s, 2, new Rng(1));
    s.events.queue.push({ defId: 'scam_collapse', day: s.day, ctx: { firm: 'Acme', amount: 1000 } });
    expect(rollEvents(s, 'queued', new Rng(1))).toBe(false);
    expect(s.events.pending).toBeNull();
    // and a one-off random event is no longer eligible once seen
    s.events.counts.book_deal = 1;
    s.user.rep.national = 90;
    const rng = new Rng(2);
    for (let i = 0; i < 200; i++) {
      rollEvents(s, 'weekly', rng);
      expect(s.events.pending?.defId).not.toBe('book_deal');
      s.events.pending = null;
    }
  });

  it('cycles recurring events through their text variants', () => {
    const s = primeState();
    const d = def('coach_praise');
    const texts = new Set<string>();
    for (let i = 0; i < 3; i++) {
      s.user.ratings = [8, 8, 8];
      s.events.log = {};
      s.events.tagLog = {};
      s.events.seasonCounts = {};
      for (let k = 0; k < 400 && s.events.pending?.defId !== d.id; k++) {
        s.events.pending = null;
        rollEvents(s, 'morning', new Rng(1000 * i + k));
      }
      expect(s.events.pending?.defId).toBe(d.id);
      texts.add(d.text(s, s.events.pending!.ctx));
      resolveEvent(s, 0, new Rng(i));
    }
    expect(texts.size).toBe(3);
  });

  it('remembers choices, and later events refer back to them', () => {
    const s = primeState();
    s.user.born += 365 * 9; // 16 again
    s.events.pending = { defId: 'first_boots_deal', day: s.day, ctx: { monthly: 150 } };
    resolveEvent(s, 1, new Rng(4));
    expect(recall(s, 'bootsHeldOut')).toBe(s.day);
    expect(s.events.queue.some((q) => q.defId === 'boots_come_back')).toBe(true);
    // the song he refused to sing comes back when he is the senior pro
    remember(s, 'refusedInitiation');
    const vet = def('veteran_initiation');
    expect(vet.text(s, { kid: 'Noah' })).toMatch(/refused to sing/);
    // a promise to a grandparent is kept (or not) in the follow-up
    remember(s, 'promiseGran', s.day - 10);
    expect(def('grandparent_goodbye').text(s, { name: 'Rose' })).toMatch(/never got that goal|kept your promise/);
  });

  it('stays deterministic for a seed', () => {
    const a = newCareer(defaultInput({ traits: ['party', 'flair'] }), { seed: 4711, db: tables });
    const b = newCareer(defaultInput({ traits: ['party', 'flair'] }), { seed: 4711, db: tables });
    const end = dayOf(2027, 3, 1);
    autoPlay(a, end);
    autoPlay(b, end);
    expect(JSON.stringify(a.events.counts)).toBe(JSON.stringify(b.events.counts));
    expect(JSON.stringify(a.events.memory ?? {})).toBe(JSON.stringify(b.events.memory ?? {}));
    expect(a.timeline.map((t) => t.text)).toEqual(b.timeline.map((t) => t.text));
    expect(Object.keys(a.events.counts).length).toBeGreaterThan(8);
  });
});

// ----- variety over a whole career

describe('a whole career stays varied', () => {
  let run: CareerRun;
  let stats: ReturnType<typeof varietyStats>;
  beforeAll(() => {
    const c = VARIETY_CAREERS[0];
    run = playCareer(c.label, defaultInput(c.input), c.seed, tables);
    stats = varietyStats(run);
  }, 120_000);

  it('plays a full career with a steady flow of events', () => {
    expect(run.seasons).toBeGreaterThanOrEqual(18);
    expect(stats.perSeason).toBeGreaterThan(18);
    expect(stats.perSeason).toBeLessThan(45);
  });

  it('shows many different events and rarely repeats one in a season', () => {
    expect(stats.distinct).toBeGreaterThanOrEqual(80);
    expect(stats.seasonRepeats / stats.events).toBeLessThan(0.2);
    expect(stats.maxSeasonRepeat.n).toBeLessThanOrEqual(5);
    expect(stats.closeRepeats).toBeLessThan(stats.events * 0.05);
    // no rolled story beat dominates (routine beats and injury rehab plans excepted)
    const rolled = Object.entries(stats.counts).filter(([id]) => {
      const d = eventDef(id)!;
      return d.trigger !== 'queued' && !d.routine;
    });
    for (const [id, n] of rolled) expect(n, id).toBeLessThanOrEqual(Math.ceil(run.seasons * 1.5));
    // recurring events vary their text
    expect(stats.textVariety).toBeGreaterThan(0.5);
  });

  it('gives every life stage and every theme its own events', () => {
    const min: Record<string, number> = { youth: 15, breakthrough: 20, prime: 40, veteran: 25, runup: 12 };
    for (const st of STAGES) expect(stats.stages[st].distinct, st).toBeGreaterThanOrEqual(min[st]);
    for (const area of AREAS) expect(stats.areas[area] ?? 0, area).toBeGreaterThanOrEqual(3);
    // chains pay off: follow-ups fired
    expect(stats.chained).toBeGreaterThan(10);
  });
});

// ----- saves from before the update

describe('saves from before the variety update', () => {
  it('load and keep playing (no theme log, season counts, memory or variant index)', () => {
    const s = newCareer(defaultInput(), { seed: 2468, db: tables });
    autoPlay(s, dayOf(2026, 10, 15));
    const raw = JSON.parse(serialize(s));
    delete raw.events.tagLog;
    delete raw.events.seasonCounts;
    delete raw.events.seasonOf;
    delete raw.events.memory;
    // an event pending in the old format, an old follow-up and one that no longer exists
    raw.events.pending = { defId: 'night_before_match', day: raw.day, ctx: { mate: 'Robin', mateId: 9999 } };
    raw.events.queue = [
      { defId: 'tabloid_photo', day: raw.day + 1, ctx: { mate: 'Robin' } },
      { defId: 'an_event_from_another_version', day: raw.day, ctx: {} },
    ];
    const old = deserialize(JSON.stringify(raw));
    const p = pendingEvent(old)!;
    expect(p.def.id).toBe('night_before_match');
    expect(BAD_TEXT.test(p.def.text(old, p.inst.ctx))).toBe(false);
    resolveEvent(old, 2, new Rng(1));
    expect(old.events.tagLog).toBeDefined();
    expect(old.events.seasonCounts?.night_before_match).toBe(1);
    expect(() => autoPlay(old, dayOf(2027, 4, 1))).not.toThrow();
    expect(old.day).toBeGreaterThanOrEqual(dayOf(2027, 4, 1));
    expect(old.events.queue.some((q) => q.defId === 'an_event_from_another_version')).toBe(false);
    // and the upgraded save round-trips
    const again = deserialize(serialize(old));
    expect(again.events.seasonOf).toBe(old.events.seasonOf);
  });

  it('drop a pending event that no longer exists', () => {
    const s = newCareer(defaultInput(), { seed: 1357, db: tables });
    s.events.pending = { defId: 'removed_in_a_later_version', day: s.day, ctx: {} };
    const t = deserialize(serialize(s));
    expect(pendingEvent(t)).toBeNull();
    expect(t.events.pending).toBeNull();
  });
});
