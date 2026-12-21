// Narrative event engine (data-driven).
//
// An EventDef declares when it can happen (trigger point + condition), how likely it is (weight =
// chance per check), cooldowns / one-off flags, how to fill its context (a teammate's name, the
// next opponent…) and a set of choices, each with an effect function that returns the outcome
// text. Effects can schedule follow-up events (pushed to the queue with a due day), so stories
// unfold over days or weeks: a night out -> tabloid photos -> a meeting with the coach.
//
// The career loop calls rollEvents() at fixed trigger points; when an event fires it becomes
// `state.events.pending` and advancing stops until the UI (or the headless auto-policy) resolves
// it with resolveEvent().
//
// Variety over a long career (see freshness()):
//   - every story beat fades the more often it has been seen (career-wide), is strongly damped
//     after its per-season quota and recovers slowly after it last fired;
//   - themes (tags: family, media, coach…) cool down too, so one week is not all press conferences;
//   - never-seen events get a novelty bonus, both in the roll and in the pick among those firing;
//   - `once` events never repeat (queued follow-ups included); events without a cooldown keep a
//     minimum gap; `routine` beats (birthdays, the summer break) are exempt and fire when due.
// Text variants: each firing stores a variant index in ctx.v (a stable per-career offset plus the
// occurrence count), so recurring events cycle through their alternative texts (see variant()).
// Memory: choices can `remember` a key (or effects call remember()), and later events read it with
// recall() to refer back to what the player did — the dressing-room song, the agent he turned down.
// Everything stays deterministic for a seed: all randomness comes from the career RNG, and the
// variant offset from a derived stream that does not advance it.

import { EVENT_DEFS } from './eventdefs';
import { Rng } from './rng';
import type { CareerState, EventInstance } from './types';

export type EventTrigger = 'morning' | 'evening' | 'matchEve' | 'postMatch' | 'weekly' | 'queued';

export type EventCtx = Record<string, string | number>;

export interface EventChoice {
  label: string;
  /** short effect preview shown under the button */
  hint?: string;
  /** false or a reason string when the choice is not possible */
  available?: (s: CareerState, ctx: EventCtx) => true | string;
  apply: (s: CareerState, ctx: EventCtx, rng: Rng) => string;
  /** preference of the headless auto-policy (higher = more likely) */
  auto?: number | ((s: CareerState) => number);
  /** narrative memory key set (to the day) when this choice is taken; later events recall() it */
  remember?: string;
}

/** themes of a story beat: anti-repetition works per theme as well as per event */
export type EventTag = 'family' | 'friends' | 'romance' | 'housing' | 'money' | 'media' | 'fans' | 'teammates' | 'coach' | 'health' | 'education' | 'charity' | 'city' | 'career' | 'agent' | 'national' | 'integrity';

export interface EventDef {
  id: string;
  category: 'club' | 'media' | 'life' | 'family' | 'romance' | 'health' | 'career' | 'national' | 'money' | 'social';
  tags?: EventTag[];
  trigger: EventTrigger;
  title: (s: CareerState, ctx: EventCtx) => string;
  text: (s: CareerState, ctx: EventCtx) => string;
  condition?: (s: CareerState) => boolean;
  /** chance per check (0..1) */
  weight?: (s: CareerState) => number;
  cooldown?: number;
  once?: boolean;
  /** routine beats (birthday, summer break) fire whenever due: no fading with repetition */
  routine?: boolean;
  /** soft quota per season before the event is strongly damped (default 2) */
  perSeason?: number;
  /** fills the context; returning null cancels the event */
  prepare?: (s: CareerState, rng: Rng) => EventCtx | null;
  choices: EventChoice[];
}

let defsById: Map<string, EventDef> | null = null;
export function eventDef(id: string): EventDef | undefined {
  if (!defsById) defsById = new Map(EVENT_DEFS.map((d) => [d.id, d]));
  return defsById.get(id);
}

// ----- anti-repetition tuning

/** minimum days between two occurrences of a non-routine event without its own cooldown */
export const DEFAULT_GAP = 30;
/** weight bonus of an event the player has never seen */
const NOVELTY = 1.6;
/** career-wide fading: weight / (1 + seen * CAREER_FADE) */
const CAREER_FADE = 0.22;
/** days after which an event is back to full weight (linear recovery from RECENT_FLOOR) */
const RECOVERY_DAYS = 200;
const RECENT_FLOOR = 0.2;
/** within its season quota each repeat costs this factor; beyond it the event is nearly muted */
const SEASON_REPEAT = 0.4;
const OVER_QUOTA = 0.03;
/** theme cool-down: [days, factor] steps for the most recent of an event's tags */
const TAG_COOLDOWN: [number, number][] = [
  [4, 0.3],
  [12, 0.65],
];

export function tagsOf(d: EventDef): string[] {
  return d.tags?.length ? d.tags : [d.category];
}

/** occurrences of an event in the current season */
export function seasonCount(state: CareerState, id: string): number {
  const ev = state.events;
  return ev.seasonOf === state.season ? ev.seasonCounts?.[id] ?? 0 : 0;
}

/**
 * Multiplier (0 .. NOVELTY) on an event's chance: fresh beats are favoured, recently and
 * frequently seen ones fade. Routine beats always return 1.
 */
export function freshness(state: CareerState, d: EventDef): number {
  if (d.routine) return 1;
  const ev = state.events;
  const seen = ev.counts[d.id] ?? 0;
  let m = seen === 0 ? NOVELTY : 1 / (1 + seen * CAREER_FADE);
  const inSeason = seasonCount(state, d.id);
  if (inSeason > 0) m *= inSeason >= (d.perSeason ?? 2) ? OVER_QUOTA : Math.pow(SEASON_REPEAT, inSeason);
  const last = ev.log[d.id];
  if (last !== undefined) m *= Math.min(1, RECENT_FLOOR + ((1 - RECENT_FLOOR) * (state.day - last)) / RECOVERY_DAYS);
  const tagLog = ev.tagLog;
  if (tagLog) {
    let since = Infinity;
    for (const t of tagsOf(d)) if (tagLog[t] !== undefined) since = Math.min(since, state.day - tagLog[t]);
    for (const [days, f] of TAG_COOLDOWN) {
      if (since < days) {
        m *= f;
        break;
      }
    }
  }
  return m;
}

function eligible(state: CareerState, d: EventDef): boolean {
  const ev = state.events;
  if (d.once && ev.counts[d.id]) return false;
  const gap = d.cooldown ?? (d.routine ? 0 : DEFAULT_GAP);
  if (gap && ev.log[d.id] !== undefined && state.day - ev.log[d.id] < gap) return false;
  if (d.category === 'romance' && !state.settings.romance) return false;
  if (d.condition && !d.condition(state)) return false;
  return true;
}

/** stable per-career variant offset of an event + how often it has been seen */
function variantIndex(state: CareerState, id: string): number {
  return Rng.derive(state.seed, `variant:${id}`).int(0, 999) + (state.events.counts[id] ?? 0);
}

/** picks the text variant of this firing (works with contexts that have no index, e.g. in tests) */
export function variant<T>(ctx: EventCtx, list: readonly T[]): T {
  const v = Math.abs(Math.floor(Number(ctx.v ?? 0))) || 0;
  return list[v % list.length];
}

function fire(state: CareerState, def: EventDef, ctx: EventCtx): void {
  state.events.pending = { defId: def.id, day: state.day, ctx: { ...ctx, v: ctx.v ?? variantIndex(state, def.id) } };
}

/** checks due follow-ups, then rolls random events of this trigger; returns true if one is pending */
export function rollEvents(state: CareerState, trigger: EventTrigger, rng: Rng): boolean {
  const ev = state.events;
  if (ev.pending) return true;
  // queued follow-ups first (any trigger point once due); one-off beats never come back
  const dueIdx = ev.queue.findIndex((q) => q.day <= state.day);
  if (dueIdx >= 0) {
    const inst = ev.queue.splice(dueIdx, 1)[0];
    const def = eventDef(inst.defId);
    if (def && !(def.once && ev.counts[def.id]) && (!def.condition || def.condition(state)) && !(def.category === 'romance' && !state.settings.romance)) {
      const ctx = def.prepare ? def.prepare(state, rng) : {};
      if (ctx) {
        fire(state, def, { ...inst.ctx, ...ctx });
        return true;
      }
    }
  }
  if (trigger === 'queued') return false;
  const firing: { def: EventDef; fresh: number }[] = [];
  for (const d of EVENT_DEFS) {
    if (d.trigger !== trigger || !eligible(state, d)) continue;
    const fresh = freshness(state, d);
    const p = (d.weight ? d.weight(state) : 0.02) * fresh;
    if (p > 0 && rng.chance(Math.min(1, p))) firing.push({ def: d, fresh });
  }
  if (firing.length === 0) return false;
  // among the beats that came up, the freshest are the likeliest
  const { def } = rng.weighted(firing, (f) => f.fresh);
  const ctx = def.prepare ? def.prepare(state, rng) : {};
  if (!ctx) return false;
  fire(state, def, ctx);
  return true;
}

export function pendingEvent(state: CareerState): { inst: EventInstance; def: EventDef } | null {
  const inst = state.events.pending;
  if (!inst) return null;
  const def = eventDef(inst.defId);
  if (!def) {
    state.events.pending = null;
    return null;
  }
  return { inst, def };
}

export function choiceAvailable(state: CareerState, c: EventChoice, ctx: EventCtx): true | string {
  return c.available ? c.available(state, ctx) : true;
}

/** bookkeeping when an event is resolved: last day, counts (career + season), themes */
function markSeen(state: CareerState, def: EventDef): void {
  const ev = state.events;
  ev.log[def.id] = state.day;
  ev.counts[def.id] = (ev.counts[def.id] ?? 0) + 1;
  if (ev.seasonOf !== state.season || !ev.seasonCounts) {
    ev.seasonOf = state.season;
    ev.seasonCounts = {};
  }
  ev.seasonCounts[def.id] = (ev.seasonCounts[def.id] ?? 0) + 1;
  const tagLog = (ev.tagLog ??= {});
  for (const t of tagsOf(def)) tagLog[t] = state.day;
}

/** applies a choice; returns the outcome text */
export function resolveEvent(state: CareerState, choiceIndex: number, rng: Rng): string {
  const p = pendingEvent(state);
  if (!p) return '';
  const choice = p.def.choices[choiceIndex] ?? p.def.choices[0];
  const ok = choiceAvailable(state, choice, p.inst.ctx);
  const chosen = ok === true ? choice : p.def.choices.find((c) => choiceAvailable(state, c, p.inst.ctx) === true) ?? choice;
  state.events.pending = null;
  markSeen(state, p.def);
  if (chosen.remember) remember(state, chosen.remember, state.day);
  const outcome = chosen.apply(state, p.inst.ctx, rng);
  state.timeline.unshift({ day: state.day, slot: state.slot, text: `${p.def.title(state, p.inst.ctx)}: ${chosen.label}`, tone: 'info' });
  if (state.timeline.length > 40) state.timeline.length = 40;
  return outcome;
}

/** headless policy: weighted by each choice's `auto` preference */
export function autoResolve(state: CareerState, rng: Rng): string {
  const p = pendingEvent(state);
  if (!p) return '';
  const options = p.def.choices.map((c, i) => ({ c, i })).filter(({ c }) => choiceAvailable(state, c, p.inst.ctx) === true);
  if (options.length === 0) return resolveEvent(state, 0, rng);
  const pick = rng.weighted(options, ({ c }) => (typeof c.auto === 'function' ? c.auto(state) : c.auto ?? 1));
  return resolveEvent(state, pick.i, rng);
}

/** schedules a follow-up (once: an event already waiting in the queue is not queued twice) */
export function queueEvent(state: CareerState, defId: string, inDays: number, ctx: EventCtx = {}): void {
  if (state.events.queue.some((q) => q.defId === defId)) return;
  state.events.queue.push({ defId, day: state.day + inDays, ctx });
}

// ----- narrative memory

/** remembers something the player did (a day, a name, a choice) for later events */
export function remember(state: CareerState, key: string, value: string | number = state.day): void {
  (state.events.memory ??= {})[key] = value;
}

export function recall(state: CareerState, key: string): string | number | undefined {
  return state.events.memory?.[key];
}

export function forget(state: CareerState, key: string): void {
  if (state.events.memory) delete state.events.memory[key];
}
