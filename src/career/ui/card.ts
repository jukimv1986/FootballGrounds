// Career cards: a shareable 1080x1350 portrait image (Instagram-friendly) of a season or of a whole
// career, drawn on a canvas in the game's look (floodlit pitch greens, chalk white, gold) with the
// footballer's portrait, the club's crest and colours, the key numbers and a "can you beat my
// career?" line with the game's address. cardData*() collect what to show from the career; the
// renderers only draw (fonts, the portrait textures and crests are loaded first).

import { dataUrl } from '../../ui/dom';
import { POSITION_NAMES } from '../core/attributes';
import { challengeVerdict, summaryOf } from '../core/challenge';
import { nationName } from '../core/data/geography';
import { ageYears, seasonEnd, seasonLabel } from '../core/dates';
import { milestoneCount } from '../core/milestones';
import { avgRating, emptyLine } from '../core/players';
import { careerTotals, peakOvr } from '../core/retirement';
import { ordinal } from '../core/season';
import type { CareerState, Club, KitPattern, RGB, StatLine } from '../core/types';
import { avatarMarkup, avatarTexturePaths, crestSvgUrl, type Look } from './components';

export const CARD_W = 1080;
export const CARD_H = 1350;
/** where the game lives (printed on the cards; the share links use the page's own address) */
export const GAME_HOME = 'https://jukimv1986.github.io/FootballGrounds/';

const C = {
  bg: '#0b1410',
  text: '#eef4ef',
  dim: '#9fb3a7',
  faint: '#6b8174',
  accent: '#3ddc84',
  gold: '#f2c14e',
  goldDeep: '#c8901f',
};
const CAPS = '"Alegreya Sans SC", "Alegreya Sans", system-ui, sans-serif';
const SANS = '"Alegreya Sans", system-ui, sans-serif';

export interface CardClub {
  name: string;
  short: string;
  colors: [RGB, RGB];
  pattern: KitPattern;
  /** crest image of a database club (generated clubs get a painted crest) */
  logo?: string;
}

interface CardIdentity {
  first: string;
  last: string;
  nation: string;
  pos: string;
  position: string;
  shirt: number;
  look: Look;
  club: CardClub | null;
}

export interface Honour {
  kind: 'trophy' | 'award';
  name: string;
  count: number;
}

export interface SeasonCardData {
  kind: 'season';
  who: CardIdentity;
  season: string;
  seasonNo: number;
  age: number;
  clubName: string;
  /** "Premier Division · finished 3rd" */
  league: string;
  ovrStart: number;
  ovrEnd: number;
  tiles: [string, string][];
  honours: Honour[];
  notes: string[];
}

export interface LegacyCardData {
  kind: 'legacy';
  who: CardIdentity;
  span: string;
  seasons: number;
  age: number;
  clubs: CardClub[];
  tiles: [string, string][];
  peak: number;
  score: number;
  honours: Honour[];
  milestones: string;
  next: string;
  /** started from a challenge: did this career beat it? */
  challenge?: { name: string; beat: boolean; mine: number; theirs: number };
}

export type CardData = SeasonCardData | LegacyCardData;

// ----- data

function cardClub(c: Club | undefined): CardClub | null {
  if (!c) return null;
  return { name: c.name, short: c.shortName, colors: c.colors, pattern: c.kitPattern, logo: c.logoUrl && c.dbTeamId !== undefined ? dataUrl(`databases/default/${c.logoUrl}`) : undefined };
}

function identity(s: CareerState, club: Club | undefined): CardIdentity {
  const u = s.user;
  return {
    first: u.first,
    last: u.last,
    nation: nationName(u.nat),
    pos: u.pos,
    position: POSITION_NAMES[u.pos],
    shirt: u.shirt,
    look: { skin: u.skin, hair: u.hair, hairColor: u.hairColor, shirt: club?.colors },
    club: cardClub(club),
  };
}

function sum(...lines: StatLine[]): StatLine {
  const t = emptyLine();
  for (const l of lines) for (const k of Object.keys(t) as (keyof StatLine)[]) t[k] += l[k];
  return t;
}

const num = (n: number) => n.toLocaleString('en');
const rating = (l: StatLine) => (l.rated ? avgRating(l).toFixed(2) : '—');

function grouped(items: { name: string }[], kind: Honour['kind']): Honour[] {
  const m = new Map<string, number>();
  for (const it of items) m.set(it.name, (m.get(it.name) ?? 0) + 1);
  return [...m.entries()].map(([name, count]) => ({ kind, name, count }));
}

/** the season card for a finished season (null when there is no record of it) */
export function seasonCardData(s: CareerState, season: number): SeasonCardData | null {
  const u = s.user;
  const i = u.history.findIndex((r) => r.season === season);
  const rec = u.history[i];
  if (!rec) return null;
  const club = rec.clubId >= 0 ? s.world.clubs[rec.clubId] : undefined;
  const senior = sum(rec.league, rec.cup, rec.continental);
  // an academy season: the U19 / reserves numbers tell the story
  const youth = rec.youth.apps > senior.apps * 2;
  const line = youth ? rec.youth : senior;
  const gk = u.pos === 'GK';
  const tiles: [string, string][] = gk
    ? [['Apps', num(line.apps)], ['Clean sheets', num(line.cleanSheets)], ['MOTM', num(line.motm)], ['Avg rating', rating(line)]]
    : [['Apps', num(line.apps)], ['Goals', num(line.goals)], ['Assists', num(line.assists)], ['Avg rating', rating(line)]];
  const notes: string[] = [];
  if (youth && senior.apps > 0) notes.push(`${senior.apps} first-team ${senior.apps === 1 ? 'app' : 'apps'}${senior.goals ? ` · ${senior.goals} ${senior.goals === 1 ? 'goal' : 'goals'}` : ''}`);
  if (rec.international.apps > 0) notes.push(`${rec.international.apps} international ${rec.international.apps === 1 ? 'app' : 'apps'}${rec.international.goals ? ` · ${rec.international.goals} ${rec.international.goals === 1 ? 'goal' : 'goals'}` : ''}`);
  if (!gk && line.motm > 0) notes.push(`Player of the match${line.motm > 1 ? ` ×${line.motm}` : ''}`);
  return {
    kind: 'season',
    who: identity(s, club),
    season: seasonLabel(season),
    seasonNo: i + 1,
    age: ageYears(u.born, seasonEnd(season)),
    clubName: `${rec.clubName}${youth ? ' U19' : ''}${rec.loan ? ' (loan)' : ''}`,
    league: `${rec.leagueName}${rec.leaguePos ? ` · finished ${ordinal(rec.leaguePos)}` : ''}`,
    ovrStart: rec.ovrStart,
    ovrEnd: rec.ovrEnd,
    tiles,
    honours: [...grouped(rec.trophies.map((name) => ({ name })), 'trophy'), ...grouped(rec.awards.map((name) => ({ name })), 'award')],
    notes,
  };
}

/** the legacy card of a finished (or running) career */
export function legacyCardData(s: CareerState): LegacyCardData {
  const u = s.user;
  const t = careerTotals(s);
  // the club he played most league games for wears the card
  const apps = new Map<number, number>();
  const order: number[] = [];
  for (const r of u.history) {
    if (r.clubId < 0) continue;
    if (!order.includes(r.clubId)) order.push(r.clubId);
    apps.set(r.clubId, (apps.get(r.clubId) ?? 0) + r.league.apps + 1);
  }
  if (u.clubId >= 0 && !order.includes(u.clubId)) order.push(u.clubId);
  const legend = [...apps.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? u.clubId;
  const first = u.history[0]?.season ?? s.season;
  const last = u.history[u.history.length - 1]?.season ?? s.season;
  const gk = u.pos === 'GK';
  const m = milestoneCount(s);
  const L = s.retired;
  let challenge: LegacyCardData['challenge'];
  if (s.challenge?.summary) {
    const mine = summaryOf(s);
    challenge = { name: s.challenge.name, beat: challengeVerdict(mine, s.challenge.summary).beat, mine: mine.score, theirs: s.challenge.summary.score };
  }
  const honours = [...grouped(u.trophies, 'trophy'), ...grouped(u.awards, 'award')].sort((a, b) => b.count - a.count || (a.kind === b.kind ? 0 : a.kind === 'trophy' ? -1 : 1));
  return {
    kind: 'legacy',
    who: identity(s, s.world.clubs[legend]),
    span: `${first} – ${last + 1}`,
    seasons: u.history.length,
    age: L?.age ?? ageYears(u.born, s.day),
    clubs: order.map((id) => cardClub(s.world.clubs[id])).filter((c): c is CardClub => !!c),
    tiles: [
      ['Seasons', num(u.history.length)],
      ['Apps', num(t.apps)],
      gk ? ['Clean sheets', num(t.cleanSheets)] : ['Goals', num(t.goals)],
      gk ? ['Avg rating', rating(t)] : ['Assists', num(t.assists)],
      ['Trophies', num(u.trophies.length)],
      ['Caps', num(u.caps)],
    ],
    peak: peakOvr(s),
    score: L?.score ?? summaryOf(s).score,
    honours,
    milestones: `${m.got} of ${m.total} milestones`,
    next: L?.next ?? '',
    challenge,
  };
}

/** the address printed on the cards ("jukimv1986.github.io/FootballGrounds") */
export function displayAddress(): string {
  return GAME_HOME.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

// ----- loading

async function loadImage(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function asDataUrl(url: string): Promise<string> {
  try {
    const blob = await (await fetch(url)).blob();
    return await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

let fontsReady: Promise<unknown> | null = null;

/** the card fonts (Alegreya Sans / SC, declared by the page): wait for them, but never forever */
function loadFonts(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  fontsReady ??= Promise.race([
    Promise.all(['900 80px "Alegreya Sans SC"', '800 40px "Alegreya Sans SC"', '700 40px "Alegreya Sans SC"', '800 40px "Alegreya Sans"'].map((f) => document.fonts.load(f).catch(() => null))),
    new Promise((r) => setTimeout(r, 4000)),
  ]);
  return fontsReady;
}

/** the portrait as an image (textures inlined: an SVG drawn as an image cannot fetch anything) */
async function portraitImage(look: Look, width: number): Promise<HTMLImageElement | null> {
  const [skin, hair] = await Promise.all(avatarTexturePaths(look).map((p) => asDataUrl(dataUrl(p))));
  const svg = avatarMarkup(look, { id: 'card', skinTex: skin, hairTex: hair, width, backdrop: false });
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
}

interface CrestArt {
  img: HTMLImageElement | null;
  /** painted crests get their letters drawn with the page font */
  label: string;
  colors: [RGB, RGB];
}

async function crestArt(c: CardClub | null): Promise<CrestArt | null> {
  if (!c) return null;
  if (c.logo) {
    const img = await loadImage(c.logo);
    if (img) return { img, label: '', colors: c.colors };
  }
  return { img: await loadImage(crestSvgUrl(c.colors, c.pattern, '')), label: c.short.substring(0, 3), colors: c.colors };
}

// ----- drawing helpers

type Ctx = CanvasRenderingContext2D;

const css = (c: RGB, a = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
const lum = (c: RGB) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
const shade = (c: RGB, f: number): RGB => [Math.round(c[0] * f), Math.round(c[1] * f), Math.round(c[2] * f)];
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * t)) as RGB;

function font(ctx: Ctx, weight: number, size: number, family = CAPS): void {
  ctx.font = `${weight} ${size}px ${family}`;
}

/** text with letter spacing (canvas letterSpacing where supported, else glyph by glyph) */
function spaced(ctx: Ctx, text: string, x: number, y: number, spacing: number, align: 'left' | 'right' | 'center' = 'left'): number {
  const ls = ctx as unknown as { letterSpacing?: string };
  const native = typeof ls.letterSpacing === 'string';
  const glyphs = Array.from(text);
  if (native) ls.letterSpacing = `${spacing}px`;
  const width = native ? ctx.measureText(text).width - spacing : glyphs.reduce((w, g) => w + ctx.measureText(g).width, 0) + spacing * (glyphs.length - 1);
  const left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  if (native) {
    ctx.fillText(text, left, y);
    ls.letterSpacing = '0px';
  } else {
    let cx = left;
    for (const g of glyphs) {
      ctx.fillText(g, cx, y);
      cx += ctx.measureText(g).width + spacing;
    }
  }
  ctx.textAlign = prev;
  return width;
}

/** the largest font size (<= max) at which the text fits the width */
function fit(ctx: Ctx, text: string, weight: number, max: number, width: number, family = CAPS, min = 12): number {
  let size = max;
  font(ctx, weight, size, family);
  while (size > min && ctx.measureText(text).width > width) {
    size -= 2;
    font(ctx, weight, size, family);
  }
  return size;
}

/** text cut with an ellipsis to fit the width (current font) */
function ellipsize(ctx: Ctx, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  roundRectPath(ctx, x, y, w, h, r);
}

/** adds a rounded rectangle to the current path (ctx.roundRect is missing in older browsers) */
function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function star(ctx: Ctx, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}

/** a small trophy cup, centred on cx, cy (size = height) */
function cup(ctx: Ctx, cx: number, cy: number, size: number): void {
  const s = size / 64;
  ctx.save();
  ctx.translate(cx - 32 * s, cy - 32 * s);
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(14, 4);
  ctx.lineTo(50, 4);
  ctx.lineTo(50, 14);
  ctx.bezierCurveTo(50, 30, 42, 38, 32, 40);
  ctx.bezierCurveTo(22, 38, 14, 30, 14, 14);
  ctx.closePath();
  ctx.rect(28, 39, 8, 11);
  roundRectPath(ctx, 19, 50, 26, 6, 2);
  roundRectPath(ctx, 15, 56, 34, 6, 2);
  ctx.fill();
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(14, 9);
  ctx.bezierCurveTo(2, 9, 2, 26, 17, 28);
  ctx.moveTo(50, 9);
  ctx.bezierCurveTo(62, 9, 62, 26, 47, 28);
  ctx.stroke();
  ctx.restore();
}

function goldFill(ctx: Ctx, y0: number, y1: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#ffe08a');
  g.addColorStop(0.55, C.gold);
  g.addColorStop(1, C.goldDeep);
  return g;
}

function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** floodlit pitch: mown stripes, chalk lines, the club's colours glowing in, light beams, grain */
function background(ctx: Ctx, colors: [RGB, RGB]): void {
  const W = CARD_W;
  const H = CARD_H;
  let g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#06100b');
  g.addColorStop(0.45, '#0c2619');
  g.addColorStop(1, '#081a11');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // mown stripes, a touch of perspective
  ctx.save();
  for (let i = -6; i < 14; i++) {
    if (i % 2) continue;
    ctx.beginPath();
    const x0 = i * 96;
    ctx.moveTo(540 + (x0 - 540) * 0.7, 0);
    ctx.lineTo(540 + (x0 + 96 - 540) * 0.7, 0);
    ctx.lineTo(540 + (x0 + 96 - 540) * 1.25, H);
    ctx.lineTo(540 + (x0 - 540) * 1.25, H);
    ctx.closePath();
    ctx.fillStyle = 'rgba(160, 255, 200, 0.028)';
    ctx.fill();
  }
  ctx.restore();
  // chalk: halfway line and centre circle
  ctx.save();
  ctx.strokeStyle = 'rgba(238, 244, 239, 0.07)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(0, 930);
  ctx.lineTo(W, 930);
  ctx.moveTo(540 + 250, 930);
  ctx.arc(540, 930, 250, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(238, 244, 239, 0.1)';
  ctx.beginPath();
  ctx.arc(540, 930, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // club colours and floodlights
  const glow = (x: number, y: number, r: number, color: string) => {
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, color);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  glow(W * 0.85, 180, 720, css(colors[0], 0.3));
  glow(W * 0.1, H * 0.78, 620, css(colors[1], 0.1));
  glow(W * 0.95, -40, 520, 'rgba(225, 255, 238, 0.16)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [a, w] of [[2.05, 0.05], [2.25, 0.035], [1.88, 0.03]] as [number, number][]) {
    ctx.beginPath();
    ctx.moveTo(W * 0.95, -40);
    ctx.lineTo(W * 0.95 + Math.cos(a - w) * 2200, -40 + Math.sin(a - w) * 2200);
    ctx.lineTo(W * 0.95 + Math.cos(a + w) * 2200, -40 + Math.sin(a + w) * 2200);
    ctx.closePath();
    g = ctx.createLinearGradient(W * 0.95, -40, W * 0.4, H * 0.7);
    g.addColorStop(0, 'rgba(200, 255, 220, 0.07)');
    g.addColorStop(1, 'rgba(200, 255, 220, 0)');
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.restore();
  // grain (seeded) and vignette
  const n = document.createElement('canvas');
  n.width = n.height = 160;
  const nc = n.getContext('2d');
  if (nc) {
    const img = nc.createImageData(160, 160);
    const rnd = mulberry(1086);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rnd() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    nc.putImageData(img, 0, 0);
    const pat = ctx.createPattern(n, 'repeat');
    if (pat) {
      ctx.save();
      ctx.globalAlpha = 0.045;
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }
  g = ctx.createRadialGradient(W / 2, H * 0.45, H * 0.35, W / 2, H * 0.5, H * 0.85);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** "FOOTBALL / CAREER" wordmark, top left */
function wordmark(ctx: Ctx, x: number, y: number): void {
  ctx.fillStyle = C.accent;
  font(ctx, 800, 26);
  spaced(ctx, 'FOOTBALL', x + 3, y + 24, 13);
  font(ctx, 900, 76);
  const g = ctx.createLinearGradient(0, y + 30, 0, y + 98);
  g.addColorStop(0.35, '#ffffff');
  g.addColorStop(1, '#b5d8c3');
  ctx.fillStyle = g;
  ctx.fillText('CAREER', x, y + 96);
  ctx.save();
  ctx.translate(x + 4, y + 110);
  ctx.transform(1, 0, -0.35, 1, 0, 0);
  const bar = ctx.createLinearGradient(0, 0, 210, 0);
  bar.addColorStop(0, C.accent);
  bar.addColorStop(1, 'rgba(61, 220, 132, 0)');
  ctx.fillStyle = bar;
  ctx.fillRect(0, 0, 210, 6);
  ctx.restore();
}

/** title block, top right: gold kicker and a big line */
function headline(ctx: Ctx, kicker: string, title: string, right: number, y: number): void {
  ctx.fillStyle = C.gold;
  font(ctx, 800, 26);
  spaced(ctx, kicker.toUpperCase(), right, y + 24, 7, 'right');
  ctx.fillStyle = C.text;
  fit(ctx, title, 900, 76, 520);
  ctx.textAlign = 'right';
  ctx.fillText(title, right, y + 96);
  ctx.textAlign = 'left';
}

function kitPattern(ctx: Ctx, pattern: KitPattern, x: number, y: number, w: number, h: number): void {
  const band = (bx: number, bw: number) => ctx.fillRect(x + bx, y, bw, h);
  switch (pattern) {
    case 'stripes':
      for (let bx = 60; bx < w; bx += 150) band(bx, 75);
      break;
    case 'pinstripes':
      for (let bx = 30; bx < w; bx += 48) band(bx, 8);
      break;
    case 'hoops':
      for (let by = 50; by < h; by += 130) ctx.fillRect(x, y + by, w, 64);
      break;
    case 'halves':
      band(w / 2, w / 2);
      break;
    case 'sash':
      ctx.beginPath();
      ctx.moveTo(x + w * 0.05, y);
      ctx.lineTo(x + w * 0.3, y);
      ctx.lineTo(x + w * 0.95, y + h);
      ctx.lineTo(x + w * 0.7, y + h);
      ctx.closePath();
      ctx.fill();
      break;
    case 'sleeves':
      ctx.fillRect(x, y, w, 46);
      break;
    case 'chevron':
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.18);
      ctx.lineTo(x + w / 2, y + h * 0.5);
      ctx.lineTo(x + w, y + h * 0.18);
      ctx.lineTo(x + w, y + h * 0.34);
      ctx.lineTo(x + w / 2, y + h * 0.66);
      ctx.lineTo(x, y + h * 0.34);
      ctx.closePath();
      ctx.fill();
      break;
    default:
      band(w * 0.44, w * 0.12);
  }
}

function drawCrest(ctx: Ctx, art: CrestArt | null, x: number, y: number, w: number): void {
  if (!art?.img) return;
  const h = art.label ? (w * 140) / 128 : (w * art.img.height) / Math.max(1, art.img.width);
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = w * 0.12;
  ctx.shadowOffsetY = w * 0.04;
  ctx.drawImage(art.img, x, y, w, h);
  ctx.restore();
  if (art.label) {
    const s = w / 128;
    const [c1] = art.colors;
    font(ctx, 800, 32 * s);
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6 * s;
    ctx.strokeStyle = css(c1);
    ctx.strokeText(art.label, x + 64 * s, y + 80 * s);
    ctx.fillStyle = lum(c1) > 0.6 ? '#101418' : '#ffffff';
    ctx.fillText(art.label, x + 64 * s, y + 80 * s);
    ctx.textAlign = 'left';
  }
}

/** the club-coloured hero panel: kit pattern, big shirt number, portrait, crest and name */
function hero(ctx: Ctx, d: CardData, portrait: HTMLImageElement | null, crest: CrestArt | null, x: number, y: number, w: number, h: number): void {
  const colors: [RGB, RGB] = d.who.club?.colors ?? [[34, 184, 106], [240, 240, 240]];
  // very light or very dark kits still read as colour on the dark card
  const base = lum(colors[0]) > 0.82 ? mix(colors[0], [170, 182, 176], 0.35) : lum(colors[0]) < 0.08 ? mix(colors[0], [40, 46, 44], 0.6) : colors[0];
  const second = Math.abs(lum(colors[1]) - lum(base)) < 0.12 ? (lum(base) > 0.5 ? shade(base, 0.6) : mix(base, [255, 255, 255], 0.5)) : colors[1];
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  roundRect(ctx, x, y, w, h, 40);
  ctx.fillStyle = css(shade(base, 0.6));
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, 40);
  ctx.clip();
  let g = ctx.createLinearGradient(x, y, x + w * 0.6, y + h);
  g.addColorStop(0, css(mix(base, [255, 255, 255], 0.08)));
  g.addColorStop(1, css(shade(base, 0.5)));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = css(second, 0.3);
  kitPattern(ctx, d.who.club?.pattern ?? 'plain', x, y, w, h);
  // sheen
  g = ctx.createLinearGradient(x, y, x + w, y + h * 0.6);
  g.addColorStop(0, 'rgba(255,255,255,0.16)');
  g.addColorStop(0.45, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // the big shirt number
  const big = String(d.who.shirt);
  font(ctx, 900, 560);
  ctx.textAlign = 'right';
  ctx.fillStyle = css(lum(base) > 0.55 ? [0, 0, 0] : [255, 255, 255], 0.14);
  ctx.fillText(big, x + w - 18, y + h * 0.86);
  ctx.textAlign = 'left';
  // portrait (no backdrop: the panel is the backdrop)
  if (portrait) {
    const pw = 520;
    const ph = pw * (140 / 120);
    const px = x + w - pw + 30;
    const py = y + h - ph + 6;
    const halo = ctx.createRadialGradient(px + pw / 2, py + ph * 0.42, 20, px + pw / 2, py + ph * 0.45, pw * 0.62);
    halo.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(px - 60, py - 40, pw + 120, ph + 40);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetX = -10;
    ctx.drawImage(portrait, px, py, pw, ph);
    ctx.restore();
  }
  // shade under the name
  g = ctx.createLinearGradient(0, y + h * 0.38, 0, y + h);
  g.addColorStop(0, 'rgba(3, 9, 6, 0)');
  g.addColorStop(1, 'rgba(3, 9, 6, 0.86)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  const lg = ctx.createRadialGradient(x + w * 0.2, y + h, 0, x + w * 0.2, y + h, w * 0.62);
  lg.addColorStop(0, 'rgba(3, 9, 6, 0.5)');
  lg.addColorStop(1, 'rgba(3, 9, 6, 0)');
  ctx.fillStyle = lg;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  // inner rim
  ctx.save();
  roundRect(ctx, x + 1.5, y + 1.5, w - 3, h - 3, 39);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
  drawCrest(ctx, crest, x + 44, y + 40, 150);
  // name: first name and a position chip, the last name big below
  const nx = x + 48;
  const nameW = w - 96;
  const last = d.who.last.toUpperCase();
  const size = fit(ctx, last, 900, 132, nameW * 0.74, CAPS, 56);
  const lastY = y + h - 52;
  const firstY = lastY - size * 0.74 - 26;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(last, nx, lastY);
  ctx.fillStyle = 'rgba(238, 244, 239, 0.88)';
  font(ctx, 800, 46);
  const first = ellipsize(ctx, d.who.first.toUpperCase(), nameW * 0.45);
  ctx.fillText(first, nx + 4, firstY);
  const fw = ctx.measureText(first).width;
  ctx.restore();
  font(ctx, 800, 24);
  const chip = `${d.who.position} · #${d.who.shirt}`;
  const cw = ctx.measureText(chip).width + 36;
  const cx = nx + 4 + fw + 22;
  roundRect(ctx, cx, firstY - 33, cw, 40, 20);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = C.text;
  ctx.fillText(chip, cx + 18, firstY - 5);
}

/** the game's OVR badge: tier colour, big number, small label */
function ovrBadge(ctx: Ctx, value: number, label: string, x: number, y: number, size: number): void {
  const v = Math.round(value);
  const tier = v >= 85 ? ['#7ef0ff', '#1d8fb3'] : v >= 75 ? ['#ffe08a', '#c8901f'] : v >= 65 ? ['#e8eef0', '#8d9aa0'] : ['#e7b48a', '#9a6236'];
  const g = ctx.createLinearGradient(0, y, 0, y + size);
  g.addColorStop(0, tier[0]);
  g.addColorStop(1, tier[1]);
  roundRect(ctx, x, y, size, size, size * 0.2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.fillStyle = '#10161a';
  ctx.textAlign = 'center';
  font(ctx, 900, size * 0.52);
  ctx.fillText(String(v), x + size / 2, y + size * 0.6);
  font(ctx, 800, size * 0.17);
  spaced(ctx, label, x + size / 2, y + size * 0.86, 2, 'center');
  ctx.textAlign = 'left';
}

/** the club colour that shows on the dark card (or the game's green) */
function visible(colors: [RGB, RGB]): RGB {
  const score = (c: RGB) => (lum(c) < 0.3 ? -1 : (Math.max(...c) - Math.min(...c)) / 255 + (lum(c) > 0.92 ? 0.1 : 0.3));
  const best = [...colors].sort((a, b) => score(b) - score(a))[0];
  return score(best) > 0 ? best : [61, 220, 132];
}

function tiles(ctx: Ctx, items: [string, string][], x: number, y: number, w: number, h: number, accent: RGB, valueSize: number): void {
  const gap = 18;
  const tw = (w - gap * (items.length - 1)) / items.length;
  items.forEach(([label, value], i) => {
    const tx = x + i * (tw + gap);
    roundRect(ctx, tx, y, tw, h, 22);
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.09)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0.03)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.save();
    roundRect(ctx, tx, y, tw, h, 22);
    ctx.clip();
    ctx.fillStyle = css(accent, 0.95);
    ctx.fillRect(tx, y, tw, 6);
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    fit(ctx, value, 900, valueSize, tw - 24);
    ctx.fillText(value, tx + tw / 2, y + h * 0.62);
    ctx.fillStyle = C.dim;
    const caps = label.toUpperCase();
    const spacing = 3;
    fit(ctx, caps, 800, 22, tw - 20 - spacing * (caps.length - 1));
    spaced(ctx, caps, tx + tw / 2, y + h - 24, spacing, 'center');
    ctx.textAlign = 'left';
  });
}

/** gold honour pills in one row (with "+N more" when they do not all fit) */
function honourPills(ctx: Ctx, honours: Honour[], x: number, y: number, w: number): void {
  let cx = x;
  font(ctx, 800, 28);
  for (let i = 0; i < honours.length; i++) {
    const hnr = honours[i];
    const rest = honours.length - i - 1;
    const reserve = rest > 0 ? 130 : 0; // room for "+N more"
    let text = `${hnr.name}${hnr.count > 1 ? ` ×${hnr.count}` : ''}`;
    if (cx + ctx.measureText(text).width + 78 + reserve > x + w) {
      if (i > 0) {
        ctx.fillStyle = C.gold;
        ctx.fillText(`+${honours.length - i} more`, cx + 6, y + 37);
        break;
      }
      text = ellipsize(ctx, text, x + w - cx - 78 - reserve);
    }
    const pw = ctx.measureText(text).width + 78;
    roundRect(ctx, cx, y, pw, 54, 27);
    ctx.fillStyle = 'rgba(242, 193, 78, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(242, 193, 78, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = goldFill(ctx, y + 8, y + 46);
    if (hnr.kind === 'trophy') cup(ctx, cx + 32, y + 27, 30);
    else {
      star(ctx, cx + 32, y + 27, 15);
      ctx.fill();
    }
    ctx.fillStyle = '#ffe9b0';
    ctx.fillText(text, cx + 56, y + 37);
    cx += pw + 14;
  }
}

/** the call to action: "Can you beat my career?" and where to play */
function footer(ctx: Ctx, ball: HTMLImageElement | null): void {
  const y = CARD_H - 128;
  const g = ctx.createLinearGradient(0, y, 0, CARD_H);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.7)');
  ctx.fillStyle = g;
  ctx.fillRect(0, y, CARD_W, CARD_H - y);
  const rule = ctx.createLinearGradient(0, 0, CARD_W, 0);
  rule.addColorStop(0, 'rgba(242, 193, 78, 0)');
  rule.addColorStop(0.25, 'rgba(242, 193, 78, 0.7)');
  rule.addColorStop(0.75, 'rgba(242, 193, 78, 0.7)');
  rule.addColorStop(1, 'rgba(242, 193, 78, 0)');
  ctx.fillStyle = rule;
  ctx.fillRect(0, y, CARD_W, 3);
  ctx.fillStyle = goldFill(ctx, y + 26, y + 70);
  font(ctx, 900, 50);
  ctx.fillText('CAN YOU BEAT MY CAREER?', 64, y + 66);
  font(ctx, 800, 28, SANS);
  ctx.fillStyle = C.dim;
  const lead = 'Play free in your browser · ';
  ctx.fillText(lead, 66, y + 106);
  ctx.fillStyle = C.accent;
  ctx.fillText(displayAddress(), 66 + ctx.measureText(lead).width, y + 106);
  if (ball) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(ball, CARD_W - 64 - 92, y + 18, 92, 92);
    ctx.restore();
  }
}

// ----- the two cards

function drawSeason(ctx: Ctx, d: SeasonCardData, art: Art): void {
  const colors = d.who.club?.colors ?? [[34, 184, 106], [240, 240, 240]];
  background(ctx, colors);
  wordmark(ctx, 64, 56);
  headline(ctx, `Season ${d.seasonNo} · age ${d.age}`, d.season, CARD_W - 64, 56);
  hero(ctx, d, art.portrait, art.crests[0] ?? null, 64, 206, CARD_W - 128, 600);
  // club and league, rating progress
  let y = 846;
  ctx.fillStyle = C.text;
  font(ctx, 900, 44);
  ctx.fillText(ellipsize(ctx, d.clubName, 620), 64, y + 40);
  ctx.fillStyle = C.dim;
  font(ctx, 800, 28, SANS);
  ctx.fillText(ellipsize(ctx, `${d.league} · ${d.who.nation}`, 640), 66, y + 84);
  const bs = 92;
  ovrBadge(ctx, d.ovrEnd, 'OVR', CARD_W - 64 - bs, y, bs);
  const delta = Math.round(d.ovrEnd) - Math.round(d.ovrStart);
  ctx.textAlign = 'right';
  ctx.fillStyle = delta > 0 ? C.accent : delta < 0 ? '#ff8a7a' : C.dim;
  font(ctx, 900, 40);
  ctx.fillText(delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : '±0', CARD_W - 64 - bs - 22, y + 52);
  ctx.fillStyle = C.faint;
  font(ctx, 800, 22);
  ctx.fillText(`FROM ${Math.round(d.ovrStart)}`, CARD_W - 64 - bs - 22, y + 82);
  ctx.textAlign = 'left';
  // the numbers
  y = 966;
  tiles(ctx, d.tiles, 64, y, CARD_W - 128, 170, visible(colors), 96);
  // honours, or the season's other highlights
  y = 1160;
  if (d.honours.length) honourPills(ctx, d.honours, 64, y, CARD_W - 128);
  else {
    const line = d.notes.length ? d.notes.join('  ·  ') : d.seasonNo === 1 ? 'Every legend starts somewhere.' : delta > 0 ? `${delta} rating points better than a year ago.` : 'On to the next one.';
    ctx.fillStyle = C.dim;
    font(ctx, 800, 30, SANS);
    ctx.fillText(ellipsize(ctx, line, CARD_W - 128), 66, y + 38);
  }
  footer(ctx, art.ball);
}

function drawLegacy(ctx: Ctx, d: LegacyCardData, art: Art): void {
  const colors = d.who.club?.colors ?? [[34, 184, 106], [240, 240, 240]];
  background(ctx, colors);
  wordmark(ctx, 64, 56);
  headline(ctx, `Career · retired at ${d.age}`, d.span, CARD_W - 64, 56);
  hero(ctx, d, art.portrait, art.crests[0] ?? null, 64, 206, CARD_W - 128, 520);
  // identity line, peak rating and legacy score
  let y = 758;
  ctx.fillStyle = C.dim;
  font(ctx, 800, 27, SANS);
  ctx.fillText(ellipsize(ctx, `${d.who.nation} · ${d.seasons} seasons · ${d.milestones}`, 500), 66, y + 34);
  ctx.fillStyle = C.text;
  font(ctx, 900, 40);
  ctx.fillText(ellipsize(ctx, d.next ? `Next: ${d.next}` : 'Retired', 500), 64, y + 84);
  const sx = CARD_W - 64 - 290;
  ovrBadge(ctx, d.peak, 'PEAK', sx - 112, y + 2, 96);
  roundRect(ctx, sx, y, 290, 100, 26);
  ctx.fillStyle = 'rgba(242, 193, 78, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(242, 193, 78, 0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = goldFill(ctx, y + 14, y + 86);
  star(ctx, sx + 50, y + 50, 30);
  ctx.fill();
  ctx.fillStyle = C.gold;
  font(ctx, 800, 21);
  spaced(ctx, 'LEGACY SCORE', sx + 92, y + 34, 3);
  ctx.fillStyle = '#ffe9b0';
  const score = d.score.toLocaleString('en');
  fit(ctx, score, 900, 60, 180);
  ctx.fillText(score, sx + 90, y + 86);
  // clubs, in order: crest with the name below
  y = 886;
  const more = d.clubs.length > 6 ? d.clubs.length - 5 : 0;
  const shown = d.clubs.slice(0, more ? 5 : 6);
  const step = (CARD_W - 128) / Math.max(4, shown.length + (more ? 1 : 0));
  shown.forEach((c, i) => {
    const cx = 64 + i * step + step / 2;
    drawCrest(ctx, art.crests[i + 1] ?? null, cx - 30, y, 60);
    ctx.fillStyle = C.dim;
    font(ctx, 800, 21);
    ctx.textAlign = 'center';
    ctx.fillText(ellipsize(ctx, c.name, step - 14), cx, y + 96);
    ctx.textAlign = 'left';
    if (i < shown.length - 1 || more) {
      ctx.fillStyle = C.faint;
      font(ctx, 800, 30);
      ctx.fillText('›', cx + step / 2 - 6, y + 44);
    }
  });
  if (more) {
    const cx = 64 + shown.length * step + step / 2;
    ctx.beginPath();
    ctx.arc(cx, y + 32, 30, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = C.text;
    font(ctx, 900, 30);
    ctx.fillText(`+${more}`, cx, y + 43);
    ctx.fillStyle = C.dim;
    font(ctx, 800, 21);
    ctx.fillText('more clubs', cx, y + 96);
    ctx.textAlign = 'left';
  }
  // the numbers
  y = 1008;
  tiles(ctx, d.tiles, 64, y, CARD_W - 128, 128, visible(colors), 64);
  // honours / challenge result
  y = 1158;
  if (d.challenge) {
    const [mine, theirs] = [d.challenge.mine.toLocaleString('en'), d.challenge.theirs.toLocaleString('en')];
    const text = d.challenge.beat ? `Beat ${d.challenge.name}'s career: ${mine} vs ${theirs}` : `${d.challenge.name}'s ${theirs} still stands (me: ${mine})`;
    honourPills(ctx, [{ kind: d.challenge.beat ? 'trophy' : 'award', name: text, count: 1 }], 64, y, CARD_W - 128);
  } else if (d.honours.length) honourPills(ctx, d.honours, 64, y, CARD_W - 128);
  else {
    ctx.fillStyle = C.dim;
    font(ctx, 800, 30, SANS);
    ctx.fillText('No trophies, but a career to be proud of.', 66, y + 38);
  }
  footer(ctx, art.ball);
}

interface Art {
  portrait: HTMLImageElement | null;
  crests: (CrestArt | null)[];
  ball: HTMLImageElement | null;
}

/** draws a card (after loading fonts and images) */
export async function renderCard(d: CardData): Promise<HTMLCanvasElement> {
  const clubs = d.kind === 'legacy' ? [d.who.club, ...d.clubs.slice(0, 6)] : [d.who.club];
  const [portrait, ball, crests] = await Promise.all([portraitImage({ ...d.who.look, shirt: d.who.club?.colors }, 520), loadImage(dataUrl('media/menu/credits/ball.png')), Promise.all(clubs.map((c) => crestArt(c))), loadFonts()]);
  const cv = document.createElement('canvas');
  cv.width = CARD_W;
  cv.height = CARD_H;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.textBaseline = 'alphabetic';
  const art: Art = { portrait, crests, ball };
  if (d.kind === 'season') drawSeason(ctx, d, art);
  else drawLegacy(ctx, d, art);
  return cv;
}

export function canvasPng(cv: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => cv.toBlob((b) => (b ? resolve(b) : reject(new Error('could not encode the image'))), 'image/png'));
}
