// QR codes on the career cards: the matrix of a challenge link is a valid QR code at error
// correction level M (checked against the standard's layout: finder and timing patterns, format and
// version information with their BCH codes), the painter covers exactly the dark modules in whole
// pixels, and the card gets 5 px modules for every challenge link that fits its footer box.
// (Decoding the rendered cards with independent decoders is done in the browser checks.)
import { describe, expect, it } from 'vitest';
import { cardQr, QR_MAX_BOX, QR_MODULE } from '../src/career/ui/card';
import { encodeChallenge, type ChallengeSetup } from '../src/career/core/challenge';
import { QR_QUIET, drawQrModules, qrMatrix, qrModulePx, qrSidePx, type QrMatrix } from '../src/ui/qr';
import { defaultInput } from './careerhelpers';

const HOME = 'https://jukimv1986.github.io/FootballGrounds/';

function challengeUrl(first: string, last: string, retired = true): string {
  const setup: ChallengeSetup = {
    seed: 2 ** 31 - 1,
    hometown: 37,
    input: defaultInput({ first, last, clubId: 143 }),
    summary: { seasons: 22, apps: 702, goals: 434, assists: 158, trophies: 28, awards: 19, caps: 129, peak: 87, score: retired ? 4106 : 120, retired },
  };
  const url = new URL(HOME);
  url.searchParams.set('career', encodeChallenge(setup));
  url.searchParams.set('ref', 'qr');
  return url.toString();
}

const dark = (m: QrMatrix, r: number, c: number) => m.modules[r * m.size + c] === 1;

/** remainder of the polynomial division (GF(2)) used by the format (0x537) and version (0x1f25) BCH codes */
function bchRemainder(value: number, generator: number): number {
  const degree = Math.floor(Math.log2(generator));
  let v = value;
  for (let bit = Math.floor(Math.log2(Math.max(1, v))); bit >= degree; bit--) if (v & (1 << bit)) v ^= generator << (bit - degree);
  return v;
}

/** the 15 format bits around the top-left finder, most significant first (ISO/IEC 18004 7.9) */
function formatBits(m: QrMatrix): number {
  const cells: [number, number][] = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  return cells.reduce((v, [r, c]) => (v << 1) | (dark(m, r, c) ? 1 : 0), 0);
}

/** the copy split between the bottom-left and top-right finders */
function formatBitsCopy(m: QrMatrix): number {
  const n = m.size;
  const cells: [number, number][] = [];
  for (let r = n - 1; r >= n - 7; r--) cells.push([r, 8]);
  for (let c = n - 8; c < n; c++) cells.push([8, c]);
  return cells.reduce((v, [r, c]) => (v << 1) | (dark(m, r, c) ? 1 : 0), 0);
}

/** the 18 version bits next to the top-right finder (versions 7+), most significant first */
function versionBits(m: QrMatrix): number {
  let v = 0;
  for (let r = 5; r >= 0; r--) for (let c = m.size - 9; c >= m.size - 11; c--) v = (v << 1) | (dark(m, r, c) ? 1 : 0);
  return v;
}

function expectValidStructure(m: QrMatrix): void {
  const n = m.size;
  expect(n).toBe(17 + 4 * m.version);
  // the three finder patterns (7x7 rings) with their light separators
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const [rr, cc] = [r0 + r, c0 + c];
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        expect(dark(m, rr, cc), `finder at ${r0},${c0}: ${r},${c}`).toBe(ring !== 2 && ring !== 4);
      }
    }
  }
  // timing patterns, and the dark module
  for (let i = 8; i < n - 8; i++) {
    expect(dark(m, 6, i)).toBe(i % 2 === 0);
    expect(dark(m, i, 6)).toBe(i % 2 === 0);
  }
  expect(dark(m, n - 8, 8)).toBe(true);
}

describe('QR matrix', () => {
  it('encodes a challenge link at level M in the smallest version, as a valid QR code', () => {
    const url = challengeUrl('Rafa', 'Lindqvist');
    const m = qrMatrix(url);
    expect(m.version).toBe(8);
    expectValidStructure(m);
    // format information: both copies agree, the BCH code checks, the level is M (indicator 00)
    const format = formatBits(m);
    expect(formatBitsCopy(m)).toBe(format);
    const unmasked = format ^ 0x5412;
    expect(bchRemainder(unmasked, 0x537)).toBe(0);
    expect(unmasked >> 13).toBe(0b00);
    // version information (versions 7+): the version number with its BCH code
    const version = versionBits(m);
    expect(version >> 12).toBe(8);
    expect(bchRemainder(version, 0x1f25)).toBe(0);
    // level M holds 152 bytes in version 8: the link (ASCII, ~125 bytes) does not fit version 7's 122
    expect(url.length).toBeGreaterThan(122);
    expect(url.length).toBeLessThanOrEqual(152);
  });

  it('grows the version with the length of the text, and is deterministic', () => {
    const short = qrMatrix('https://example.com/');
    const long = qrMatrix(challengeUrl('X'.repeat(20), 'Y'.repeat(24)));
    expect(short.version).toBeLessThan(long.version);
    expectValidStructure(short);
    expectValidStructure(long);
    expect(qrMatrix(challengeUrl('Rafa', 'Lindqvist')).modules).toEqual(qrMatrix(challengeUrl('Rafa', 'Lindqvist')).modules);
    // the levels: L holds more than M at the same version
    expect(qrMatrix(challengeUrl('Rafa', 'Lindqvist'), 'L').version).toBeLessThan(8);
  });

  it('encodes non-ASCII text as UTF-8 bytes', () => {
    // 'é' is 2 bytes in UTF-8: 13 of them (26 bytes) need version 2 at level L (version 1 holds 17 bytes)
    expect(qrMatrix('é'.repeat(13), 'L').version).toBe(2);
    expect(qrMatrix('e'.repeat(13), 'L').version).toBe(1);
  });

  it('throws when the text does not fit a QR code', () => {
    expect(() => qrMatrix('x'.repeat(3000))).toThrow();
  });
});

describe('QR painting', () => {
  it('covers exactly the dark modules, in whole pixels', () => {
    const m = qrMatrix(challengeUrl('Rafa', 'Lindqvist'));
    const px = 5;
    const side = m.size * px;
    const ink = new Uint8Array(side * side);
    const rects: number[][] = [];
    const ctx = {
      fillStyle: '',
      fillRect(x: number, y: number, w: number, h: number) {
        rects.push([x, y, w, h]);
        for (let yy = y - 10; yy < y - 10 + h; yy++) for (let xx = x - 20; xx < x - 20 + w; xx++) ink[yy * side + xx]++;
      },
    } as unknown as CanvasRenderingContext2D;
    drawQrModules(ctx, m, 20.4, 9.6, px, '#000');
    expect(rects.flat().every(Number.isInteger)).toBe(true);
    for (let r = 0; r < m.size; r++) {
      for (let c = 0; c < m.size; c++) {
        for (let yy = r * px; yy < (r + 1) * px; yy++) for (let xx = c * px; xx < (c + 1) * px; xx++) expect(ink[yy * side + xx]).toBe(dark(m, r, c) ? 1 : 0);
      }
    }
    // runs of dark modules are merged: about one rectangle for every two dark modules
    expect(rects.length).toBeLessThan(m.modules.reduce((a, b) => a + b, 0) * 0.6);
  });

  it('sizes the code with its quiet zone in whole-pixel modules', () => {
    const m = qrMatrix(challengeUrl('Rafa', 'Lindqvist'));
    expect(QR_QUIET).toBe(4);
    expect(qrModulePx(m, 290)).toBe(5);
    expect(qrSidePx(m, 5)).toBe((49 + 8) * 5);
    expect(qrModulePx(m, 100, 3)).toBe(3);
  });
});

describe('the QR code on the career cards', () => {
  it('draws challenge links with 5 px modules, quiet zone included in the tile', () => {
    for (const [first, last] of [['Rafa', 'Lindqvist'], ['Maximiliano Alejandr', 'Fernández-Villanueva'], ['X'.repeat(20), 'Y'.repeat(24)]]) {
      for (const retired of [false, true]) {
        const url = challengeUrl(first, last, retired);
        const qr = cardQr(url)!;
        expect(qr, url).not.toBeNull();
        expect(qr.px).toBe(QR_MODULE);
        expect(qr.matrix.version).toBeGreaterThanOrEqual(7);
        expect(qr.matrix.version).toBeLessThanOrEqual(9);
        expect(qr.side).toBe((qr.matrix.size + 2 * QR_QUIET) * QR_MODULE);
        expect(qr.side).toBeLessThanOrEqual(QR_MAX_BOX);
      }
    }
  });

  it('shrinks the modules only for links that would not fit the box, and gives up on absurd ones', () => {
    // 44 CJK letters (3 bytes each in UTF-8, a third more in base64): version 12
    const qr = cardQr(challengeUrl('李小龍'.repeat(6) + '李小', '王大明'.repeat(8)))!;
    expect(qr.px).toBeLessThan(QR_MODULE);
    expect(qr.px).toBeGreaterThanOrEqual(3);
    expect(qr.side).toBeLessThanOrEqual(QR_MAX_BOX);
    expect(cardQr(undefined)).toBeNull();
    expect(cardQr('')).toBeNull();
    expect(cardQr(HOME + '?x=' + 'a'.repeat(900))).toBeNull();
    expect(cardQr('x'.repeat(5000))).toBeNull();
  });
});
