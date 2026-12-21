// Shared toolkit for the narrative event catalogues (eventdefs.ts, eventstories.ts): applying
// effects to the interlocking meters, looking up the people in his life, the life stage, text
// templates with placeholders and narrative memory.

import { ageAt } from './dates';
import { variant, recall, remember, type EventCtx } from './events';
import { hasTrait, userAge } from './footballer';
import { club, city } from './index';
import { agent, bumpAffinity, isFamily, partner, peopleOf } from './life';
import { addMoney } from './messages';
import { nationName } from './data/geography';
import { trainingDef, type TrainingKey } from './data/lifestyle';
import { Rng, clamp } from './rng';
import { applyXp } from './training';
import { nextUserFixture } from './results';
import { teamName } from './competitions';
import type { CareerState, Person, PersonRole } from './types';

export { variant, recall, remember };

// ----- effects

export interface Fx {
  morale?: number;
  energy?: number;
  prof?: number;
  social?: number;
  family?: number;
  romance?: number;
  home?: number;
  football?: number;
  money?: number;
  moneyLabel?: string;
  repLocal?: number;
  repNat?: number;
  followers?: number;
  coach?: number;
  teammates?: number;
  fitness?: number;
  form?: number;
  partner?: number;
  sleep?: number;
  /** mental fatigue (burnout meter) */
  mental?: number;
  sharpness?: number;
}

export function fx(s: CareerState, e: Fx): void {
  const f = s.user;
  const h = s.life.happiness;
  if (e.morale) f.morale = clamp(f.morale + e.morale, 0, 100);
  if (e.energy) f.energy = clamp(f.energy + e.energy, 0, 100);
  if (e.prof) f.professionalism = clamp(f.professionalism + e.prof, 0, 100);
  if (e.social) h.social = clamp(h.social + e.social, 0, 100);
  if (e.family) {
    h.family = clamp(h.family + e.family, 0, 100);
    for (const p of s.life.people) if (!p.gone && isFamily(p)) p.affinity = clamp(p.affinity + e.family * 0.8, 0, 100);
  }
  if (e.romance) h.romance = clamp(h.romance + e.romance, 0, 100);
  if (e.home) h.home = clamp(h.home + e.home, 0, 100);
  if (e.football) h.football = clamp(h.football + e.football, 0, 100);
  if (e.money) addMoney(s, e.money, e.moneyLabel ?? 'Expense');
  if (e.repLocal) f.rep.local = clamp(f.rep.local + e.repLocal, 0, 100);
  if (e.repNat) f.rep.national = clamp(f.rep.national + e.repNat, 0, 100);
  if (e.followers) f.followers = Math.max(0, Math.round(f.followers + (Math.abs(e.followers) < 1 ? f.followers * e.followers : e.followers)));
  if (e.coach) {
    const c = s.life.people.find((p) => p.role === 'coach' && !p.gone);
    if (c) c.affinity = clamp(c.affinity + e.coach, 0, 100);
  }
  if (e.teammates) for (const p of peopleOf(s, 'teammate')) p.affinity = clamp(p.affinity + e.teammates, 0, 100);
  if (e.fitness) f.fitness = clamp(f.fitness + e.fitness, 0, 100);
  if (e.form) f.form = clamp(f.form + e.form, 0, 100);
  if (e.partner) {
    const p = partner(s);
    if (p) p.affinity = clamp(p.affinity + e.partner, 0, 100);
  }
  if (e.sleep) s.life.sleepMult *= e.sleep;
  if (e.mental) s.life.fatigueMental = clamp(s.life.fatigueMental + e.mental, 0, 100);
  if (e.sharpness) f.sharpness = clamp(f.sharpness + e.sharpness, 0, 100);
}

/** relationship change for one person (by id), with the usual diminishing returns */
export function bump(s: CareerState, id: unknown, delta: number): Person | undefined {
  const p = s.life.people.find((x) => x.id === Number(id));
  if (p) {
    bumpAffinity(p, delta);
    if (delta > 0) p.lastContact = s.day;
  }
  return p;
}

/** extra work on a training area: `sessions` worth of XP (respects age and natural caps) */
export function train(s: CareerState, key: TrainingKey, sessions: number): string {
  applyXp(s, key, sessions);
  return trainingDef(key).name.toLowerCase();
}

/** a price in the local cost of living */
export function cost(s: CareerState, base: number): number {
  return Math.round(base * city(s, s.life.cityId).cost);
}

/** an amount relative to his weekly wage, never below `min` */
export function wages(s: CareerState, weeks: number, min: number): number {
  return Math.round(Math.max(min, s.user.contract.wage * weeks) / 50) * 50;
}

export function canAfford(s: CareerState, amount: number): true | string {
  return s.life.money >= amount ? true : 'Not enough money';
}

// ----- who and where

export function mate(s: CareerState, rng: Rng): Person | null {
  const list = peopleOf(s, 'teammate');
  return list.length ? rng.pick(list) : null;
}

export function coachName(s: CareerState): string {
  const c = s.life.people.find((p) => p.role === 'coach' && !p.gone);
  return c ? `${c.first} ${c.last}` : 'the coach';
}

export function clubName(s: CareerState): string {
  return club(s, s.user.clubId)?.name ?? 'your club';
}

export function cityName(s: CareerState): string {
  return city(s, s.life.cityId).name;
}

export function hometownName(s: CareerState): string {
  return city(s, s.life.hometown).name;
}

export function rivalName(s: CareerState): string {
  const c = club(s, s.user.clubId);
  return c && c.rivalId >= 0 ? club(s, c.rivalId)?.name ?? 'your rivals' : 'your rivals';
}

export function relative(s: CareerState, role: PersonRole): Person | undefined {
  return s.life.people.find((p) => p.role === role && !p.gone);
}

export function partnerName(s: CareerState): string {
  return partner(s)?.first ?? 'your partner';
}

export function agentName(s: CareerState): string {
  const a = agent(s);
  return a ? `${a.first} ${a.last}` : 'your agent';
}

export function hasClub(s: CareerState): boolean {
  return s.user.clubId >= 0;
}

export function isSeason(s: CareerState): boolean {
  const m = new Date(s.day * 86400000).getUTCMonth() + 1;
  return m >= 8 || m <= 5;
}

export function month(s: CareerState): number {
  return new Date(s.day * 86400000).getUTCMonth() + 1;
}

export function matchTomorrow(s: CareerState): boolean {
  const f = nextUserFixture(s);
  return !!f && f.day === s.day + 1;
}

export function recentRatings(s: CareerState, n: number): number[] {
  return s.user.ratings.slice(-n);
}

export function avg(a: number[]): number {
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
}

export function coachAffinity(s: CareerState): number {
  return s.life.people.find((p) => p.role === 'coach' && !p.gone)?.affinity ?? 50;
}

export function opponentName(s: CareerState): string {
  const f = nextUserFixture(s);
  if (!f) return 'the opposition';
  const oppId = f.home === s.user.clubId ? f.away : f.home;
  return teamName(s, oppId);
}

/** senior appearances over the whole career (league, cup, continental) */
export function seniorApps(s: CareerState): number {
  const u = s.user;
  const past = u.history.reduce((a, h) => a + h.league.apps + h.cup.apps + h.continental.apps, 0);
  return past + u.season.league.apps + u.season.cup.apps + u.season.continental.apps;
}

// ----- life stages

/** academy footballer (youth squad or youth contract) */
export function inAcademy(s: CareerState): boolean {
  return hasClub(s) && (s.user.squad === 'youth' || s.user.contract.kind === 'youth');
}

/** first-team footballer finding his feet */
export function breakingThrough(s: CareerState): boolean {
  return hasClub(s) && s.user.squad === 'first' && userAge(s) < 21.5;
}

export function inPrime(s: CareerState): boolean {
  const a = userAge(s);
  return hasClub(s) && s.user.squad === 'first' && a >= 21.5 && a < 30;
}

export function veteran(s: CareerState): boolean {
  return hasClub(s) && s.user.squad === 'first' && userAge(s) >= 30;
}

export function npcAge(s: CareerState, born: number): number {
  return Math.floor(ageAt(born, s.day));
}

// ----- text

/**
 * Fills {placeholders} in a template: the event context first, then the career: {first}, {last},
 * {club}, {city}, {hometown}, {coach}, {partner}, {agent}, {rival}, {nation}, {mum}, {dad},
 * {sibling}, {friend}. Unknown keys are left as they are (a test checks none survive).
 */
export function fill(s: CareerState, c: EventCtx, template: string): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => {
    if (c[key] !== undefined) return String(c[key]);
    switch (key) {
      case 'first':
        return s.user.first;
      case 'last':
        return s.user.last;
      case 'club':
        return clubName(s);
      case 'city':
        return cityName(s);
      case 'hometown':
        return hometownName(s);
      case 'coach':
        return coachName(s);
      case 'partner':
        return partnerName(s);
      case 'agent':
        return agentName(s);
      case 'rival':
        return rivalName(s);
      case 'nation':
        return nationName(s.user.nat);
      case 'mum':
        return relative(s, 'mother')?.first ?? 'Mum';
      case 'dad':
        return relative(s, 'father')?.first ?? 'Dad';
      case 'sibling':
        return relative(s, 'sibling')?.first ?? 'your cousin';
      case 'friend':
        return peopleOf(s, 'friend').sort((a, b) => b.affinity - a.affinity)[0]?.first ?? 'your oldest mate';
      default:
        return m;
    }
  });
}

/** one of several texts (cycles with each occurrence, see events.ts), with placeholders filled */
export function vary(s: CareerState, c: EventCtx, list: readonly string[]): string {
  return fill(s, c, variant(c, list));
}

export { hasTrait, userAge, clamp };
