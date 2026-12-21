// Challenge links: "can you beat my career?". The code in ?career=<code> carries everything needed
// to start a career exactly like someone else's: the world seed (the same clubs, cities and people),
// the creator's choices (position, talent, traits, look, academy, hometown, options) and the in-game
// name of the sharer's footballer, plus a tiny summary of what that career achieved, so the friend
// knows what to beat. Nothing else: no personal data, only what was typed into the creator.
//
// Format: base64url (no padding) of
//   byte 0   format version (CHALLENGE_VERSION)
//   ...      the fields in the order of writeSetup(): bytes, LEB128 varints, length-prefixed UTF-8
//   last 2   checksum (FNV-1a folded to 16 bits) of everything before: catches cut or mangled links
// A new layout gets a new version number; decodeChallenge() rejects versions it does not know, and
// anything that does not decode to a valid creator setup.

import { POSITIONS } from './attributes';
import { ALL_NATION_KEYS } from './data/geography';
import { ageYears, dayOf, ymd } from './dates';
import { HAIR_COLORS, HAIR_STYLES, TALENTS, TRAITS, creatorInputOf, type CreatorInput } from './footballer';
import { careerTotals, legacyScore, peakOvr } from './retirement';
import type { CareerOrigin, CareerState, ChallengeSummary, TraitKey } from './types';

export const CHALLENGE_VERSION = 1;

/** what a challenge link starts: a career like the sharer's (input.first/last = their footballer) */
export interface ChallengeSetup {
  /** world seed */
  seed: number;
  input: CreatorInput;
  /** city the family lives in; null = the academy's city */
  hometown: number | null;
  /** what the sharer achieved (null: just the setup) */
  summary: ChallengeSummary | null;
}

const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
/** creator limits (characters) for the first and last name */
const FIRST_MAX = 20;
const LAST_MAX = 24;
const MAX_CODE_LENGTH = 400;
const MAX_ID = 100_000;

const F_AGE16 = 1;
const F_LEFT = 2;
const F_ROMANCE = 4;
const F_SUMMARY = 8;
const F_RETIRED = 16;

/** summary field limits: anything above is a forged or broken link */
const SUMMARY_LIMITS: [keyof ChallengeSummary, number][] = [
  ['seasons', 60],
  ['apps', 5000],
  ['goals', 5000],
  ['assists', 5000],
  ['trophies', 500],
  ['awards', 500],
  ['caps', 1000],
  ['peak', 99],
  ['score', 1_000_000],
];

// ----- bytes

class Writer {
  readonly bytes: number[] = [];
  u8(v: number): void {
    this.bytes.push(v & 0xff);
  }
  varint(v: number): void {
    let n = Math.max(0, Math.floor(v));
    while (n >= 0x80) {
      this.bytes.push((n % 0x80) | 0x80);
      n = Math.floor(n / 0x80);
    }
    this.bytes.push(n);
  }
  str(s: string): void {
    const b = new TextEncoder().encode(s);
    this.varint(b.length);
    for (const x of b) this.bytes.push(x);
  }
}

class Reader {
  pos = 0;
  constructor(readonly bytes: Uint8Array) {}
  u8(): number {
    if (this.pos >= this.bytes.length) throw new Error('truncated');
    return this.bytes[this.pos++];
  }
  varint(): number {
    let v = 0;
    let mul = 1;
    for (let i = 0; i < 5; i++) {
      const b = this.u8();
      v += (b & 0x7f) * mul;
      if (!(b & 0x80)) return v;
      mul *= 0x80;
    }
    throw new Error('bad varint');
  }
  str(maxBytes: number): string {
    const n = this.varint();
    if (n > maxBytes || this.pos + n > this.bytes.length) throw new Error('bad string');
    const s = new TextDecoder('utf-8', { fatal: true }).decode(this.bytes.subarray(this.pos, this.pos + n));
    this.pos += n;
    return s;
  }
}

function checksum(bytes: ArrayLike<number>, n: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < n; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 16) ^ h) & 0xffff;
}

function toBase64Url(bytes: number[]): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): Uint8Array {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ----- names

/** a name as the creator accepts it: no control characters, trimmed, at most `max` characters */
export function cleanName(s: string, max: number): string {
  return Array.from(s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim()).slice(0, max).join('').trim();
}

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number.isFinite(v) ? v : lo)));

// ----- encode / decode

/** the URL-safe code for a challenge (always decodes back with decodeChallenge) */
export function encodeChallenge(setup: ChallengeSetup): string {
  const i = setup.input;
  const w = new Writer();
  const summary = setup.summary;
  w.u8(CHALLENGE_VERSION);
  w.u8((i.age === 16 ? F_AGE16 : 0) | (i.foot === 'L' ? F_LEFT : 0) | (i.romance ? F_ROMANCE : 0) | (summary ? F_SUMMARY : 0) | (summary?.retired ? F_RETIRED : 0));
  w.varint(clampInt(setup.seed, 0, 2 ** 31 - 1));
  w.varint(clampInt(i.clubId, 0, MAX_ID));
  w.varint(setup.hometown === null ? 0 : clampInt(setup.hometown, 0, MAX_ID) + 1);
  w.varint(Math.max(0, ALL_NATION_KEYS.indexOf(i.nat)));
  w.u8(Math.max(0, POSITIONS.indexOf(i.pos)));
  w.varint((clampInt(i.birthMonth, 1, 12) - 1) * 28 + clampInt(i.birthDay, 1, 28) - 1);
  w.u8(clampInt(i.height * 100, 162, 200) - 150);
  w.u8(clampInt(i.weight, 55, 100));
  const hair = Math.max(0, (HAIR_STYLES as readonly string[]).indexOf(i.hair));
  const color = Math.max(0, (HAIR_COLORS as readonly string[]).indexOf(i.hairColor));
  w.u8((clampInt(i.skin, 1, 4) - 1) | (hair << 2) | (color << 5));
  // traits in their order (it decides the order of the profile sums): one nibble each, index + 1
  let traits = 0;
  const known = i.traits.map((t) => TRAITS.findIndex((x) => x.key === t)).filter((k, n, all) => k >= 0 && all.indexOf(k) === n);
  known.slice(0, 3).forEach((k, n) => (traits += (k + 1) * 16 ** n));
  w.varint(traits);
  w.u8(Math.max(0, TALENTS.findIndex((t) => t.key === i.talent)) | (Math.max(0, DIFFICULTIES.indexOf(i.difficulty)) << 2));
  w.u8(clampInt(i.shirt, 1, 99));
  w.str(cleanName(i.first, FIRST_MAX));
  w.str(cleanName(i.last, LAST_MAX));
  if (summary) for (const [k, max] of SUMMARY_LIMITS) w.varint(clampInt(summary[k] as number, 0, max));
  const sum = checksum(w.bytes, w.bytes.length);
  w.u8(sum >> 8);
  w.u8(sum);
  return toBase64Url(w.bytes);
}

/** the setup in a challenge code, or null when the code is broken, forged or from an unknown version */
export function decodeChallenge(code: string | null | undefined): ChallengeSetup | null {
  if (typeof code !== 'string') return null;
  const text = code.trim();
  if (!text || text.length > MAX_CODE_LENGTH || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
  try {
    const bytes = fromBase64Url(text);
    if (bytes.length < 16) return null;
    const n = bytes.length - 2;
    if (checksum(bytes, n) !== ((bytes[n] << 8) | bytes[n + 1])) return null;
    const r = new Reader(bytes.subarray(0, n));
    if (r.u8() !== CHALLENGE_VERSION) return null;
    const flags = r.u8();
    if (flags & ~(F_AGE16 | F_LEFT | F_ROMANCE | F_SUMMARY | F_RETIRED)) return null;
    const seed = r.varint();
    const clubId = r.varint();
    const home = r.varint();
    const nat = ALL_NATION_KEYS[r.varint()];
    const pos = POSITIONS[r.u8()];
    const birth = r.varint();
    const height = r.u8() + 150;
    const weight = r.u8();
    const look = r.u8();
    let packed = r.varint();
    const tb = r.u8();
    const shirt = r.u8();
    const first = r.str(FIRST_MAX * 4);
    const last = r.str(LAST_MAX * 4);
    const hair = HAIR_STYLES[(look >> 2) & 7];
    const hairColor = HAIR_COLORS[look >> 5];
    const talent = TALENTS[tb & 3]?.key;
    const difficulty = DIFFICULTIES[tb >> 2];
    if (seed >= 2 ** 31 || clubId > MAX_ID || home > MAX_ID + 1 || !nat || !pos || birth >= 12 * 28) return null;
    if (height < 162 || height > 200 || weight < 55 || weight > 100 || !hair || !hairColor || !talent || !difficulty || shirt < 1 || shirt > 99) return null;
    if (first !== cleanName(first, FIRST_MAX) || last !== cleanName(last, LAST_MAX)) return null;
    if (packed >= 16 ** 3) return null;
    const traits: TraitKey[] = [];
    for (; packed > 0; packed = Math.floor(packed / 16)) {
      const t = TRAITS[(packed % 16) - 1]?.key;
      if (!t || traits.includes(t)) return null;
      traits.push(t);
    }
    for (const t of traits) if (TRAITS.find((x) => x.key === t)?.excludes?.some((x) => traits.includes(x))) return null;
    let summary: ChallengeSummary | null = null;
    if (flags & F_SUMMARY) {
      const s: Record<string, number | boolean> = {};
      for (const [k, max] of SUMMARY_LIMITS) {
        const v = r.varint();
        if (v > max) return null;
        s[k] = v;
      }
      s.retired = !!(flags & F_RETIRED);
      summary = s as unknown as ChallengeSummary;
    } else if (flags & F_RETIRED) return null;
    if (r.pos !== n) return null;
    return {
      seed,
      hometown: home === 0 ? null : home - 1,
      summary,
      input: {
        first,
        last,
        nat,
        age: flags & F_AGE16 ? 16 : 15,
        birthMonth: Math.floor(birth / 28) + 1,
        birthDay: (birth % 28) + 1,
        pos,
        foot: flags & F_LEFT ? 'L' : 'R',
        height: height / 100,
        weight,
        skin: (look & 3) + 1,
        hair,
        hairColor,
        traits,
        talent,
        clubId,
        romance: !!(flags & F_ROMANCE),
        difficulty,
        shirt,
      },
    };
  } catch {
    return null;
  }
}

// ----- from a career

/** the creator's choices of a career (rebuilt from the footballer for saves made before they were stored) */
export function originOf(state: CareerState): CareerOrigin {
  if (state.origin) return state.origin;
  const u = state.user;
  const b = ymd(u.born);
  const adjust = state.settings.difficulty === 'easy' ? 0.03 : state.settings.difficulty === 'hard' ? -0.02 : 0;
  const talent = [...TALENTS].sort((x, y) => Math.abs(x.potential + adjust - u.potential) - Math.abs(y.potential + adjust - u.potential))[0].key;
  const academy = u.history.find((r) => r.clubId >= 0)?.clubId ?? Math.max(0, u.clubId);
  return {
    input: {
      first: u.first,
      last: u.last,
      nat: u.nat,
      age: ageYears(u.born, dayOf(state.startSeason, 7, 1)) >= 16 ? 16 : 15,
      birthMonth: b.m,
      birthDay: Math.min(28, b.d),
      pos: u.pos,
      foot: u.foot,
      height: u.height,
      weight: u.weight,
      skin: u.skin,
      hair: u.hair,
      hairColor: u.hairColor,
      traits: [...u.traits],
      talent,
      clubId: academy,
      romance: state.settings.romance,
      difficulty: state.settings.difficulty,
      shirt: u.shirt,
    },
    hometown: state.life.hometown,
  };
}

/** what the career has achieved so far (senior club totals, like the hall of fame) */
export function summaryOf(state: CareerState): ChallengeSummary {
  const u = state.user;
  const t = careerTotals(state);
  return {
    seasons: u.history.length,
    apps: t.apps,
    goals: t.goals,
    assists: t.assists,
    trophies: u.trophies.length,
    awards: u.awards.length,
    caps: u.caps,
    peak: peakOvr(state),
    score: state.retired?.score ?? legacyScore(state),
    retired: !!state.retired,
  };
}

/** a challenge to start a career like this one (with its in-game name and what it achieved) */
export function challengeFromState(state: CareerState, withSummary = true): ChallengeSetup {
  const o = originOf(state);
  const academy = state.world.clubs[o.input.clubId];
  return {
    seed: state.seed,
    input: { ...creatorInputOf(o.input), first: state.user.first, last: state.user.last },
    hometown: academy && o.hometown === academy.cityId ? null : o.hometown,
    summary: withSummary ? summaryOf(state) : null,
  };
}

export function challengerName(setup: Pick<ChallengeSetup, 'input'>): string {
  return `${setup.input.first} ${setup.input.last}`.trim() || 'A friend';
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** "18 seasons · 112 goals · 6 trophies · 40 caps · legacy 1,840" (an academy kid: "1 season · OVR 53") */
export function describeSummary(s: ChallengeSummary, opts: { position?: string } = {}): string {
  const parts = [plural(s.seasons, 'season')];
  if (s.apps === 0) parts.push(`OVR ${s.peak}`);
  else {
    if (opts.position === 'GK' || s.goals < 5) parts.push(plural(s.apps, 'app'));
    if (opts.position !== 'GK') parts.push(plural(s.goals, 'goal'));
  }
  if (s.trophies) parts.push(plural(s.trophies, 'trophy', 'trophies'));
  if (s.caps) parts.push(plural(s.caps, 'cap'));
  if (s.retired) parts.push(`legacy ${s.score.toLocaleString('en')}`);
  return parts.join(' · ');
}

/** how a career compares with the one that challenged it (legacy score, the game's overall measure) */
export function challengeVerdict(mine: ChallengeSummary, theirs: ChallengeSummary): { beat: boolean; margin: number } {
  return { beat: mine.score > theirs.score, margin: mine.score - theirs.score };
}
