// Shared bits for the art generator: fonts, colour tokens, small SVG helpers and the in-page
// drawing helpers (seeded random numbers) that the canvas-based pieces use.
import { readFileSync } from 'node:fs';

export const ROOT = new URL('../../', import.meta.url).pathname;
export const PUBLIC = ROOT + 'public/';
export const MEDIA = ROOT + 'public/data/media/';

const fontDir = MEDIA + 'fonts/alegreya/';
const fontData = (file) => 'data:font/ttf;base64,' + readFileSync(fontDir + file).toString('base64');

/**
 * Only fonts shipped in the repo (Alegreya Sans, OFL) so the output is the same on every machine.
 * "FC Caps" = Alegreya Sans SC (small caps) in 700/800/900, "FC Sans" = Alegreya Sans ExtraBold.
 */
export const FONT_CSS = `
@font-face { font-family: 'FC Sans'; font-weight: 800; src: url(${fontData('AlegreyaSans-ExtraBold.ttf')}) format('truetype'); }
@font-face { font-family: 'FC Caps'; font-weight: 700; src: url(${fontData('AlegreyaSansSC-Bold.ttf')}) format('truetype'); }
@font-face { font-family: 'FC Caps'; font-weight: 800; src: url(${fontData('AlegreyaSansSC-ExtraBold.ttf')}) format('truetype'); }
@font-face { font-family: 'FC Caps'; font-weight: 900; src: url(${fontData('AlegreyaSansSC-Black.ttf')}) format('truetype'); }
`;

/** the game's UI tokens (src/ui/theme.css) */
export const C = {
  bg: '#0b1410',
  bgElev: '#13211a',
  bgElev2: '#1b2e24',
  text: '#eef4ef',
  textDim: '#9fb3a7',
  accent: '#3ddc84',
  accentStrong: '#22b86a',
  accentInk: '#062414',
  gold: '#f2c14e',
  info: '#5db2ff',
  danger: '#ff5d5d',
  mandarin: '#ff8a1c',
};

/** the classic 2D football icon (centre pentagon, spokes, edge pentagons) as an SVG group, centred on 0,0 */
export function ballIcon(r, { fill = '#fff', ink = '#0b1410', stroke = 0.05, id = 'ball', rot = -90 } = {}) {
  const rad = (a) => (a * Math.PI) / 180;
  const f = (v) => v.toFixed(2);
  const centre = r * 0.31; // centre pentagon circumradius
  const d = r * 0.9; // outer pentagon centres
  const rp = r * 0.3; // outer pentagon circumradius
  const squash = 0.72; // radial foreshortening of the outer pentagons
  /** vertex j of outer pentagon k (j = 0 points at the centre) */
  const outer = (k, j) => {
    const a = rad(rot + 72 * k);
    const t = rad(180 + 72 * j);
    const u = Math.cos(t) * rp * squash;
    const v = Math.sin(t) * rp;
    return [Math.cos(a) * (d + u) - Math.sin(a) * v, Math.sin(a) * (d + u) + Math.cos(a) * v];
  };
  const centreV = (k) => [Math.cos(rad(rot + 72 * k)) * centre, Math.sin(rad(rot + 72 * k)) * centre];
  const line = (p, q) => `<line x1="${f(p[0])}" y1="${f(p[1])}" x2="${f(q[0])}" y2="${f(q[1])}"/>`;
  let s = `<defs><clipPath id="${id}"><circle r="${r}"/></clipPath></defs><circle r="${r}" fill="${fill}"/>`;
  s += `<g clip-path="url(#${id})" fill="${ink}" stroke="${ink}" stroke-width="${f(r * stroke)}" stroke-linejoin="round" stroke-linecap="round">`;
  s += `<polygon points="${[0, 1, 2, 3, 4].map((k) => centreV(k).map(f).join(',')).join(' ')}"/>`;
  for (let k = 0; k < 5; k++) {
    s += `<polygon points="${[0, 1, 2, 3, 4].map((j) => outer(k, j).map(f).join(',')).join(' ')}"/>`;
    s += line(centreV(k), outer(k, 0));
    const p = outer(k, 4);
    const q = outer((k + 1) % 5, 1);
    s += line(p, q);
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const len = Math.hypot(m[0], m[1]);
    s += line(m, [(m[0] / len) * r * 1.1, (m[1] / len) * r * 1.1]);
  }
  s += `</g><circle r="${f(r - (r * stroke) / 2)}" fill="none" stroke="${ink}" stroke-width="${f(r * stroke)}"/>`;
  return s;
}

/** the Mandarina Games mandarin (fruit + leaf), centred on 0,0, about 2r wide */
export function mandarinIcon(r, { outline = null, id = 'mandarin' } = {}) {
  return `
  <defs>
    <radialGradient id="${id}g" cx="0.36" cy="0.34" r="0.75">
      <stop offset="0" stop-color="#ffc062"/><stop offset="0.45" stop-color="#ff9a1f"/><stop offset="1" stop-color="#e2600a"/>
    </radialGradient>
    <linearGradient id="${id}l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5fd17a"/><stop offset="1" stop-color="#1f8a45"/></linearGradient>
  </defs>
  ${outline ? `<circle cy="${r * 0.12}" r="${r * 0.9 + r * 0.1}" fill="${outline}"/>` : ''}
  <circle cy="${r * 0.12}" r="${r * 0.9}" fill="url(#${id}g)"/>
  <path d="M${-r * 0.5} ${r * 0.62} Q 0 ${r * 0.9} ${r * 0.52} ${r * 0.58}" fill="none" stroke="#c94f05" stroke-opacity="0.35" stroke-width="${r * 0.07}" stroke-linecap="round"/>
  <ellipse cx="${-r * 0.32}" cy="${-r * 0.22}" rx="${r * 0.22}" ry="${r * 0.13}" transform="rotate(-35 ${-r * 0.32} ${-r * 0.22})" fill="#fff" fill-opacity="0.5"/>
  <path d="M0 ${-r * 0.74} L ${r * 0.02} ${-r * 0.92}" stroke="#6b3b12" stroke-width="${r * 0.12}" stroke-linecap="round"/>
  <path d="M${r * 0.02} ${-r * 0.86} C ${r * 0.2} ${-r * 1.22}, ${r * 0.78} ${-r * 1.22}, ${r * 0.98} ${-r * 1.02} C ${r * 0.74} ${-r * 0.7}, ${r * 0.26} ${-r * 0.62}, ${r * 0.02} ${-r * 0.86} Z" fill="url(#${id}l)"/>
  <path d="M${r * 0.1} ${-r * 0.88} Q ${r * 0.5} ${-r * 0.98} ${r * 0.88} ${-r * 1.0}" fill="none" stroke="#bff0c9" stroke-opacity="0.7" stroke-width="${r * 0.04}" stroke-linecap="round"/>`;
}

/** in-page helpers injected into every canvas page: seeded PRNG + a couple of drawing utilities */
export const PAGE_HELPERS = `
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function makeRng(seed) { const r = mulberry32(seed); const f = (a = 0, b = 1) => a + r() * (b - a); f.int = (a, b) => Math.floor(f(a, b + 1)); f.pick = (arr) => arr[Math.floor(r() * arr.length)]; f.gauss = () => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }; return f; }
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function glow(ctx, x, y, r, color, alpha = 1) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.restore(); }
`;
