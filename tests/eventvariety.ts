// Event variety measurement: plays whole careers headlessly and records every narrative event that
// fires (id, day, age, life stage, themes, the text the player read). Shared by
// tests/career-events.test.ts (variety targets) and scripts/event-variety.mjs (the full report
// over several careers with different seeds, positions and personalities).

import type { DatabaseTables } from '../src/game/data/database';
import { autoPlay } from '../src/career/core/autoplay';
import { newCareer } from '../src/career/core/career';
import { ageAt, dayOf } from '../src/career/core/dates';
import { eventDef } from '../src/career/core/events';
import type { CreatorInput } from '../src/career/core/footballer';
import type { CareerState } from '../src/career/core/types';

export type Stage = 'youth' | 'breakthrough' | 'prime' | 'veteran' | 'runup';
export const STAGES: Stage[] = ['youth', 'breakthrough', 'prime', 'veteran', 'runup'];
export const AREAS = ['family', 'friends', 'romance', 'housing', 'money', 'media', 'fans', 'teammates', 'coach', 'health', 'education', 'charity', 'city', 'career', 'agent', 'national', 'integrity'] as const;

export interface FiredEvent {
  id: string;
  day: number;
  season: number;
  age: number;
  stage: Stage;
  tags: string[];
  queued: boolean;
  text: string;
}

export interface CareerRun {
  label: string;
  seasons: number;
  retiredAge: number | null;
  fired: FiredEvent[];
  state: CareerState;
}

/** life stage at the moment an event fires (the run-up is fixed afterwards from the retirement day) */
export function lifeStage(s: CareerState): Stage {
  const age = ageAt(s.user.born, s.day);
  if (s.user.squad === 'youth' || s.user.contract.kind === 'youth') return 'youth';
  if (age < 21.5) return 'breakthrough';
  if (age < 30) return 'prime';
  return 'veteran';
}

/** plays a career from the creator input until retirement (or `untilDay`) recording every event */
export function playCareer(label: string, input: CreatorInput, seed: number, db: DatabaseTables, untilDay = dayOf(2062, 1, 1)): CareerRun {
  const state = newCareer(input, { seed, db });
  const fired: FiredEvent[] = [];
  autoPlay(state, untilDay, {
    onStop: (r, s) => {
      if (r !== 'event' || !s.events.pending) return;
      const inst = s.events.pending;
      const def = eventDef(inst.defId);
      if (!def) return;
      fired.push({
        id: def.id,
        day: s.day,
        season: s.season,
        age: ageAt(s.user.born, s.day),
        stage: lifeStage(s),
        tags: def.tags?.length ? [...def.tags] : [def.category],
        queued: def.trigger === 'queued',
        text: `${def.title(s, inst.ctx)} | ${def.text(s, inst.ctx)}`,
      });
    },
  });
  // the last two seasons before hanging up the boots are the retirement run-up
  if (state.retired) for (const e of fired) if (e.day >= state.retired.retiredDay - 730 && e.stage !== 'youth') e.stage = 'runup';
  return { label, seasons: state.user.history.length, retiredAge: state.retired?.age ?? null, fired, state };
}

export interface VarietyStats {
  label: string;
  seasons: number;
  events: number;
  perSeason: number;
  distinct: number;
  /** most repeated event over the career */
  maxRepeat: { id: string; n: number };
  /** occurrences beyond the first of the same event within one season, summed over seasons */
  seasonRepeats: number;
  /** most times one event fired within a single season */
  maxSeasonRepeat: { id: string; n: number; season: number };
  /** the same event again within 60 days */
  closeRepeats: number;
  /** recurring events (3+ times): distinct texts / occurrences */
  textVariety: number;
  /** follow-up / chain events */
  chained: number;
  stages: Record<Stage, { events: number; distinct: number }>;
  areas: Record<string, number>;
  counts: Record<string, number>;
}

export function varietyStats(run: CareerRun): VarietyStats {
  const counts: Record<string, number> = {};
  for (const e of run.fired) counts[e.id] = (counts[e.id] ?? 0) + 1;
  const max = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] ?? ['-', 0];
  const bySeason = new Map<number, Record<string, number>>();
  for (const e of run.fired) {
    const m = bySeason.get(e.season) ?? {};
    m[e.id] = (m[e.id] ?? 0) + 1;
    bySeason.set(e.season, m);
  }
  let seasonRepeats = 0;
  let maxSeason = { id: '-', n: 0, season: 0 };
  for (const [season, m] of bySeason) {
    for (const [id, n] of Object.entries(m)) {
      if (n > 1) seasonRepeats += n - 1;
      if (n > maxSeason.n) maxSeason = { id, n, season };
    }
  }
  let closeRepeats = 0;
  const last: Record<string, number> = {};
  for (const e of run.fired) {
    if (last[e.id] !== undefined && e.day - last[e.id] < 60) closeRepeats++;
    last[e.id] = e.day;
  }
  let occ = 0;
  let distinctTexts = 0;
  for (const [id, n] of Object.entries(counts)) {
    if (n < 3) continue;
    occ += n;
    distinctTexts += new Set(run.fired.filter((e) => e.id === id).map((e) => e.text)).size;
  }
  const stages = Object.fromEntries(STAGES.map((st) => [st, { events: 0, distinct: 0 }])) as VarietyStats['stages'];
  for (const st of STAGES) {
    const list = run.fired.filter((e) => e.stage === st);
    stages[st] = { events: list.length, distinct: new Set(list.map((e) => e.id)).size };
  }
  const areas: Record<string, number> = Object.fromEntries(AREAS.map((a) => [a, 0]));
  for (const e of run.fired) for (const t of e.tags) areas[t] = (areas[t] ?? 0) + 1;
  return {
    label: run.label,
    seasons: run.seasons,
    events: run.fired.length,
    perSeason: run.fired.length / Math.max(1, run.seasons),
    distinct: Object.keys(counts).length,
    maxRepeat: { id: max[0], n: max[1] },
    seasonRepeats,
    maxSeasonRepeat: maxSeason,
    closeRepeats,
    textVariety: occ ? distinctTexts / occ : 1,
    chained: run.fired.filter((e) => e.queued).length,
    stages,
    areas,
    counts,
  };
}

/** a spread of characters: positions, personalities and talents */
export const VARIETY_CAREERS: { label: string; seed: number; input: Partial<CreatorInput> }[] = [
  { label: 'CM professional leader', seed: 31337, input: { pos: 'CM', traits: ['professional', 'leader'], talent: 'promising' } },
  { label: 'CF party hothead', seed: 1101, input: { pos: 'CF', traits: ['party', 'hothead'], talent: 'promising', first: 'Jamie', last: 'Reed' } },
  { label: 'GK introvert loyal', seed: 2202, input: { pos: 'GK', traits: ['introvert', 'loyal'], talent: 'promising', first: 'Sam', last: 'Hale', shirt: 1 } },
  { label: 'CB family humble', seed: 3303, input: { pos: 'CB', traits: ['family', 'humble'], talent: 'grafter', first: 'Leo', last: 'Brandt', shirt: 5 } },
  { label: 'LM flair media', seed: 4404, input: { pos: 'LM', traits: ['flair', 'media'], talent: 'wonderkid', first: 'Kai', last: 'Okafor', shirt: 11 } },
  { label: 'RB ambitious resilient', seed: 5505, input: { pos: 'RB', traits: ['ambitious', 'resilient'], talent: 'promising', first: 'Theo', last: 'Lund', shirt: 2 } },
];
