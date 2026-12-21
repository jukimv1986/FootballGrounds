// Challenge links ("can you beat my career?"): the code round-trips the creator setup and the
// sharer's summary, starts an identical career, and rejects broken or forged codes.
import { describe, expect, it } from 'vitest';
import { newCareer } from '../src/career/core/career';
import { CHALLENGE_VERSION, challengeFromState, challengeVerdict, cleanName, decodeChallenge, describeSummary, encodeChallenge, originOf, summaryOf, type ChallengeSetup } from '../src/career/core/challenge';
import type { ChallengeSummary } from '../src/career/core/types';
import { defaultInput, loadTables } from './careerhelpers';

const tables = loadTables();

const summary: ChallengeSummary = { seasons: 18, apps: 512, goals: 203, assists: 88, trophies: 7, awards: 3, caps: 64, peak: 88, score: 1840, retired: true };

function setup(overrides: Partial<ChallengeSetup> = {}): ChallengeSetup {
  return { seed: 123456789, input: defaultInput(), hometown: null, summary, ...overrides };
}

/** base64url <-> bytes and the codec's checksum, to forge codes with a valid checksum */
function bytesOf(code: string): number[] {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  return [...atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))].map((c) => c.charCodeAt(0));
}
function codeOf(bytes: number[]): string {
  let h = 0x811c9dc5;
  const body = bytes.slice(0, -2);
  for (const b of body) h = Math.imul(h ^ b, 0x01000193);
  const sum = ((h >>> 16) ^ h) & 0xffff;
  return btoa(String.fromCharCode(...body, sum >> 8, sum & 0xff)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('challenge codes', () => {
  it('round-trips the creator setup and the summary', () => {
    const s = setup();
    const code = encodeChallenge(s);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(90);
    expect(decodeChallenge(code)).toEqual(s);
  });

  it('round-trips every kind of choice (unicode names, left foot, age 16, hometown, no summary)', () => {
    const s = setup({
      seed: 2 ** 31 - 1,
      hometown: 37,
      summary: null,
      input: defaultInput({ first: 'Zoë', last: 'Ødegård-Núñez', nat: 'MAR', age: 16, birthMonth: 12, birthDay: 28, pos: 'GK', foot: 'L', height: 1.97, weight: 91, skin: 4, hair: 'bald', hairColor: 'red', traits: ['leader', 'resilient', 'family'], talent: 'wonderkid', clubId: 143, romance: false, difficulty: 'hard', shirt: 1 }),
    });
    expect(decodeChallenge(encodeChallenge(s))).toEqual(s);
    const running = setup({ summary: { ...summary, retired: false, score: 0, seasons: 0 } });
    expect(decodeChallenge(encodeChallenge(running))).toEqual(running);
  });

  it('only carries what the creator accepts', () => {
    const s = setup({ input: defaultInput({ first: '  Al\u0000ex\u200b  ', last: 'X'.repeat(40), height: 2.4, weight: 20, shirt: 140, traits: ['ambitious', 'loyal', 'humble', 'flair'] }) });
    const back = decodeChallenge(encodeChallenge(s))!;
    expect(back.input.first).toBe('Alex');
    expect(back.input.last).toBe('X'.repeat(24));
    expect(back.input.height).toBe(2);
    expect(back.input.weight).toBe(55);
    expect(back.input.shirt).toBe(99);
    expect(back.input.traits).toEqual(['ambitious', 'loyal', 'humble']);
    expect(cleanName('a\u202eb', 20)).toBe('ab');
  });

  it('rejects garbage, cut and mangled links gracefully', () => {
    const code = encodeChallenge(setup());
    for (const bad of [null, undefined, '', '   ', 'hello world', '%%%%', 'abc', 'A'.repeat(500), 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', code.slice(0, -3), code.slice(0, 20), code + 'AA']) {
      expect(decodeChallenge(bad as string)).toBeNull();
    }
    // every single-character change is caught (checksum)
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (let i = 0; i < code.length; i += 3) {
      const c = alphabet[(alphabet.indexOf(code[i]) + 17) % 64];
      expect(decodeChallenge(code.substring(0, i) + c + code.substring(i + 1))).toBeNull();
    }
  });

  it('rejects unknown versions and impossible setups even with a valid checksum', () => {
    const bytes = bytesOf(encodeChallenge(setup()));
    expect(decodeChallenge(codeOf(bytes))).not.toBeNull();
    expect(bytes[0]).toBe(CHALLENGE_VERSION);
    expect(decodeChallenge(codeOf([CHALLENGE_VERSION + 1, ...bytes.slice(1)]))).toBeNull();
    expect(decodeChallenge(codeOf([bytes[0], 0xff, ...bytes.slice(2)]))).toBeNull();
    // trailing bytes
    expect(decodeChallenge(codeOf([...bytes.slice(0, -2), 7, 0, 0]))).toBeNull();
    // personality traits the creator never allows together
    expect(decodeChallenge(encodeChallenge(setup({ input: defaultInput({ traits: ['professional', 'party'] }) })))).toBeNull();
  });
});

describe('challenges from a career', () => {
  const state = newCareer(defaultInput({ first: 'Rafa', last: 'Lindqvist', pos: 'AM', talent: 'wonderkid', traits: ['flair', 'media'], clubId: 31 }), { seed: 424242, db: tables, hometown: 3 });

  it('starts an identical career for the friend', () => {
    const decoded = decodeChallenge(encodeChallenge(challengeFromState(state)))!;
    expect(decoded.seed).toBe(424242);
    expect(decoded.input.first).toBe('Rafa');
    const friend = newCareer({ ...decoded.input, first: 'Sam', last: 'Okafor' }, { seed: decoded.seed, db: tables, hometown: decoded.hometown ?? undefined, challenge: { name: 'Rafa Lindqvist', summary: decoded.summary } });
    expect(friend.user.stats).toEqual(state.user.stats);
    expect(friend.user.potential).toBe(state.user.potential);
    expect(friend.user.clubId).toBe(state.user.clubId);
    expect(friend.life.hometown).toBe(state.life.hometown);
    expect(friend.world.clubs.map((c) => c.name)).toEqual(state.world.clubs.map((c) => c.name));
    expect(friend.challenge).toEqual({ name: 'Rafa Lindqvist', summary: decoded.summary });
    expect(friend.user.first).toBe('Sam');
  });

  it('rebuilds the setup of saves made before it was stored', () => {
    const stored = challengeFromState(state);
    const old = { ...state, origin: undefined };
    expect(challengeFromState(old)).toEqual(stored);
    expect(originOf(old).input.talent).toBe('wonderkid');
  });

  it('summarises and compares careers', () => {
    const s = summaryOf(state);
    expect(s).toMatchObject({ seasons: 0, goals: 0, trophies: 0, retired: false });
    expect(describeSummary(summary)).toBe('18 seasons · 203 goals · 7 trophies · 64 caps · legacy 1,840');
    expect(describeSummary({ ...summary, retired: false, trophies: 0, caps: 0 }, { position: 'GK' })).toBe('18 seasons · 512 apps');
    expect(describeSummary({ ...summary, seasons: 1, apps: 0, goals: 0, trophies: 0, caps: 0, peak: 53, retired: false })).toBe('1 season · OVR 53');
    expect(challengeVerdict({ ...summary, score: 2000 }, summary)).toEqual({ beat: true, margin: 160 });
    expect(challengeVerdict(summary, summary).beat).toBe(false);
  });
});
