// Pitch-side ad boards (1024x64, a 16:1 strip seen from far away): bold lettering, simple shapes,
// strong contrast. Every sponsor is invented. Match::RandomizeAdboards puts a random one of the
// files in media/textures/adboards/ on each board of the stadium.
import { C, ballIcon, mandarinIcon } from './common.mjs';

const W = 1024;
const H = 64;

const BASE_CSS = `
.board { position: absolute; inset: 0; display: flex; align-items: center; overflow: hidden; font-family: 'FC Caps'; white-space: nowrap; }
.board > * { flex: none; }
.cap { line-height: 1; display: block; padding-top: 0.06em; }
.sp { flex: 1 1 0; }
svg { display: block; overflow: visible; }
`;

const svg = (w, h, body, vb = `0 0 ${w} ${h}`) => `<svg width="${w}" height="${h}" viewBox="${vb}">${body}</svg>`;

// ------------------------------------------------------------------ icons

const icons = {
  drop: (fg, cut) =>
    svg(40, 48, `<path d="M20 2 C 28 14, 37 24, 37 32 A 17 17 0 0 1 3 32 C 3 24, 12 14, 20 2 Z" fill="${fg}"/>
      <path d="M22 16 L 12 33 L 19 33 L 16 44 L 28 26 L 21 26 L 24 16 Z" fill="${cut}"/>`),
  spark: (c) => svg(30, 30, `<path d="M15 0 L 18 12 L 30 15 L 18 18 L 15 30 L 12 18 L 0 15 L 12 12 Z" fill="${c}"/>`),
  keystone: (c) =>
    svg(44, 44, `<path d="M4 42 V 22 A 18 18 0 0 1 40 22 V 42 H 31 V 23 A 9 9 0 0 0 13 23 V 42 Z" fill="${c}"/>
      <path d="M17 2 H 27 L 25 12 H 19 Z" fill="${c}"/>`),
  lark: (c) =>
    svg(60, 34, `<path d="M1 12 C 10 6, 20 7, 27 17 C 29 14, 31 14, 33 17 C 40 7, 50 6, 59 12 C 50 12, 42 16, 35 25 L 30 31 L 25 25 C 18 16, 10 12, 1 12 Z" fill="${c}"/>`),
  bars: (c, hi) =>
    svg(40, 40, [0, 1, 2, 3].map((i) => `<rect x="${i * 10 + 1}" y="${30 - i * 9}" width="7" height="${10 + i * 9}" rx="2.5" fill="${i === 3 ? hi : c}"/>`).join('')),
  megaphone: (bg, fg) =>
    svg(48, 48, `<rect width="48" height="48" rx="12" fill="${bg}"/>
      <path d="M11 20 H 18 L 33 11 V 37 L 18 28 H 11 Z" fill="${fg}"/><rect x="15" y="28" width="5" height="9" rx="1.5" fill="${fg}"/>
      <path d="M37 18 Q 41 24 37 30" stroke="${fg}" stroke-width="3" fill="none" stroke-linecap="round"/>`),
  vee: (a, b) => svg(46, 36, `<path d="M0 0 H 11 L 23 24 L 35 0 H 46 L 28 36 H 18 Z" fill="${a}"/><path d="M14 0 H 20 L 23 7 L 26 0 H 32 L 23 18 Z" fill="${b}"/>`),
  bolt: (c) => svg(22, 34, `<path d="M14 0 L 0 20 H 9 L 6 34 L 22 12 H 12 Z" fill="${c}"/>`),
  pie: (crust, filling) =>
    svg(54, 40, `<path d="M4 30 A 23 23 0 0 1 50 30 Z" fill="${crust}"/>
      <path d="M2 30 H 52 L 47 39 H 7 Z" fill="${filling}"/>
      ${[12, 20, 28, 36, 44].map((x) => `<circle cx="${x}" cy="30" r="3.2" fill="${filling}"/>`).join('')}
      <path d="M17 18 L 21 22 M 27 13 L 27 19 M 37 18 L 33 22" stroke="${filling}" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M20 9 q -3 -4 0 -8 M 30 8 q -3 -4 0 -8" stroke="${crust}" stroke-opacity="0.55" stroke-width="2" fill="none" stroke-linecap="round"/>`),
  bean: (c, line) =>
    svg(30, 40, `<ellipse cx="15" cy="20" rx="12" ry="17" transform="rotate(20 15 20)" fill="${c}"/>
      <path d="M19 4 C 9 14, 21 24, 11 36" stroke="${line}" stroke-width="3" fill="none" stroke-linecap="round"/>`),
  sun: (c, ray) =>
    svg(46, 46, `<circle cx="23" cy="23" r="10" fill="${c}"/>${Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 5;
      return `<line x1="${23 + Math.cos(a) * 14.5}" y1="${23 + Math.sin(a) * 14.5}" x2="${23 + Math.cos(a) * 21}" y2="${23 + Math.sin(a) * 21}" stroke="${ray}" stroke-width="3.6" stroke-linecap="round"/>`;
    }).join('')}`),
  turbine: (c) =>
    svg(30, 50, `<path d="M14 18 L 13 50 H 17 L 16 18 Z" fill="${c}"/><circle cx="15" cy="17" r="2.6" fill="${c}"/>
      ${[0, 120, 240].map((r) => `<path d="M15 17 L 13.5 2 Q 15 0 16.5 2 Z" fill="${c}" transform="rotate(${r + 15} 15 17)"/>`).join('')}`),
  watch: (c, face) =>
    svg(42, 42, `<circle cx="21" cy="21" r="19" fill="none" stroke="${c}" stroke-width="3"/><circle cx="21" cy="21" r="15" fill="${face}"/>
      ${Array.from({ length: 12 }, (_, i) => `<line x1="21" y1="${i % 3 ? 8 : 7}" x2="21" y2="${i % 3 ? 10 : 12}" stroke="${c}" stroke-width="${i % 3 ? 1.4 : 2.4}" transform="rotate(${i * 30} 21 21)"/>`).join('')}
      <line x1="21" y1="21" x2="21" y2="11" stroke="${c}" stroke-width="2.4" stroke-linecap="round" transform="rotate(-50 21 21)"/>
      <line x1="21" y1="21" x2="21" y2="8.5" stroke="${c}" stroke-width="1.6" stroke-linecap="round" transform="rotate(60 21 21)"/><circle cx="21" cy="21" r="2" fill="${c}"/>`),
  heartBall: (heart, ball) =>
    svg(48, 44, `<path d="M24 42 C 6 30, 0 20, 4 11 C 8 2, 20 2, 24 11 C 28 2, 40 2, 44 11 C 48 20, 42 30, 24 42 Z" fill="${heart}"/>
      <g transform="translate(24 20)">${ballIcon(9, { fill: ball, ink: heart, id: 'hb' })}</g>`),
  ball: (r, fill, ink, id) => svg(r * 2, r * 2, `<g transform="translate(${r} ${r})">${ballIcon(r, { fill, ink, id })}</g>`),
  mandarin: (r, outline, id) => svg(r * 2.2, r * 2.4, `<g transform="translate(${r * 1.0} ${r * 1.32})">${mandarinIcon(r, { outline, id })}</g>`),
};

// ------------------------------------------------------------------ boards

const boards = [
  {
    name: 'velochill',
    css: `.velochill { background: linear-gradient(100deg, #008f9c 0%, #13b9a6 48%, #8fdc4a 100%); padding: 0 28px; gap: 14px; }
      .velochill::before { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(115deg, rgba(255,255,255,0) 0 60px, rgba(255,255,255,0.10) 60px 74px); }
      .velochill .name { font-weight: 900; font-size: 46px; color: #fff; transform: skewX(-12deg); letter-spacing: 0.02em; text-shadow: 0 3px 0 rgba(0, 70, 74, 0.35); }
      .velochill .tag { font-weight: 800; font-size: 15px; letter-spacing: 0.16em; color: #04363a; }
      .velochill > * { position: relative; }`,
    html: () => {
      const unit = `${icons.drop('#fff', '#0aa59f')}<span class="cap name">Velochill</span><span><span class="cap tag">Isotonic</span><span class="cap tag">Refuel</span></span>`;
      return `${unit}<span class="sp"></span>${unit}<span class="sp"></span>${icons.drop('#fff', '#5cc96a')}`;
    },
  },
  {
    name: 'flintfoot',
    css: `.flintfoot { background: #111214; gap: 18px; }
      .flintfoot .slash { width: 150px; height: 64px; background: repeating-linear-gradient(115deg, #ff3b2f 0 14px, transparent 14px 26px); }
      .flintfoot .slash.r { transform: scaleX(-1); }
      .flintfoot .name { font-weight: 900; font-size: 50px; color: #fff; letter-spacing: 0.05em; transform: skewX(-14deg); }
      .flintfoot .tag { font-weight: 800; font-size: 19px; letter-spacing: 0.24em; color: #ff3b2f; }`,
    html: () =>
      `<span class="slash"></span><span class="sp"></span><span class="cap name">Flintfoot</span>${icons.spark('#ff3b2f')}<span class="cap tag">Built for the strike</span><span class="sp"></span><span class="slash r"></span>`,
  },
  {
    name: 'harbourstone',
    css: `.harbourstone { background: linear-gradient(180deg, #13335c, #0a1f3b); padding: 0 34px; gap: 16px; }
      .harbourstone::before, .harbourstone::after { content: ''; position: absolute; left: 0; right: 0; height: 3px; background: #d6ac4f; }
      .harbourstone::before { top: 4px; } .harbourstone::after { bottom: 4px; }
      .harbourstone .name { font-weight: 800; font-size: 40px; letter-spacing: 0.1em; color: #f1cf78; }
      .harbourstone .bank { font-weight: 900; font-size: 40px; letter-spacing: 0.1em; color: #fff; }
      .harbourstone .tag { font-weight: 700; font-size: 18px; letter-spacing: 0.2em; color: #c9d6e8; }
      .harbourstone .dot { width: 6px; height: 6px; border-radius: 50%; background: #d6ac4f; }`,
    html: () =>
      `${icons.keystone('#f1cf78')}<span class="cap name">Harbourstone</span><span class="cap bank">Bank</span><span class="sp"></span><span class="cap tag">Savings</span><span class="dot"></span><span class="cap tag">Mortgages</span><span class="dot"></span><span class="cap tag">Business</span>`,
  },
  {
    name: 'aerolark',
    css: `.aerolark { background: linear-gradient(90deg, #0b4aa8 0%, #1d84e0 55%, #47b8f2 100%); padding: 0 30px; gap: 12px; }
      .aerolark .trail { position: absolute; height: 3px; border-radius: 2px; background: linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.55)); }
      .aerolark .name { position: relative; font-weight: 900; font-size: 46px; color: #fff; letter-spacing: 0.04em; transform: skewX(-10deg); }
      .aerolark .tag { position: relative; font-weight: 800; font-size: 20px; letter-spacing: 0.26em; color: #ffe28a; margin-left: 10px; }
      .aerolark svg { position: relative; }`,
    html: () => {
      const trails = [
        [40, 14, 300], [520, 46, 260], [330, 52, 140], [800, 12, 180],
      ].map(([x, y, w]) => `<span class="trail" style="left:${x}px;top:${y}px;width:${w}px"></span>`).join('');
      const unit = `${icons.lark('#fff')}<span class="cap name">Aerolark</span><span class="cap tag">Fly further</span>`;
      return `${trails}${unit}<span class="sp"></span>${unit}`;
    },
  },
  {
    name: 'signalo',
    css: `.signalo { background: linear-gradient(90deg, #4a0c7a 0%, #a3127f 55%, #ff2e63 100%); padding: 0 34px; gap: 12px; }
      .signalo .name { font-family: 'FC Sans'; font-weight: 800; font-size: 54px; color: #fff; letter-spacing: -0.01em; padding-top: 0; margin-top: -8px; }
      .signalo .tag { font-weight: 800; font-size: 18px; letter-spacing: 0.18em; color: #ffe8f1; margin-left: 8px; }
      .signalo .g5 { font-weight: 900; font-size: 22px; color: #4a0c7a; background: #ffd54f; border-radius: 6px; padding: 5px 8px 3px; }`,
    html: () => {
      const unit = `${icons.bars('#fff', '#ffd54f')}<span class="cap name">signalo</span><span class="cap g5">5G</span><span class="cap tag">for every fan</span>`;
      return `${unit}<span class="sp"></span>${unit}`;
    },
  },
  {
    name: 'terrace',
    css: `.terrace { background: #121a24; padding: 0 30px; gap: 14px; }
      .terrace::before { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, rgba(255,255,255,0.035) 0 2px, transparent 2px 22px); }
      .terrace > * { position: relative; }
      .terrace .name { font-weight: 900; font-size: 46px; color: #fff; letter-spacing: 0.08em; }
      .terrace .app { font-weight: 800; font-size: 20px; letter-spacing: 0.14em; color: #ffe14d; }
      .terrace .tag { font-weight: 700; font-size: 17px; letter-spacing: 0.12em; color: #c7d2de; }
      .terrace .pill { font-weight: 800; font-size: 15px; letter-spacing: 0.12em; color: #121a24; background: #fff; border-radius: 99px; padding: 6px 12px 4px; }`,
    html: () =>
      `${icons.megaphone('#ffe14d', '#121a24')}<span class="cap name">Terrace</span><span class="cap app">The fan app</span><span class="sp"></span><span class="cap tag">Match chat · Live stats · Chants</span><span class="sp"></span><span class="cap pill">No betting. Just football.</span>`,
  },
  {
    name: 'vantaro',
    css: `.vantaro { background: linear-gradient(180deg, #f6f8fa 0%, #d5dce2 100%); gap: 16px; padding-left: 34px; }
      .vantaro .name { font-weight: 800; font-size: 40px; letter-spacing: 0.42em; color: #15191d; }
      .vantaro .panel { margin-left: auto; height: 64px; display: flex; align-items: center; gap: 12px; padding: 0 34px 0 70px; background: #15191d; clip-path: polygon(40px 0, 100% 0, 100% 100%, 0 100%); }
      .vantaro .tag { font-weight: 800; font-size: 22px; letter-spacing: 0.2em; color: #fff; }`,
    html: () =>
      `${icons.vee('#15191d', '#00a8ff')}<span class="cap name">Vantaro</span><span class="panel">${icons.bolt('#00a8ff')}<span class="cap tag">Electric. Effortless.</span></span>`,
  },
  {
    name: 'pitchside_pies',
    css: `.pitchside_pies { background: #f7bd35; gap: 16px; padding: 0 30px; }
      .pitchside_pies::before, .pitchside_pies::after { content: ''; position: absolute; left: 0; right: 0; height: 10px;
        background: radial-gradient(circle at 10px 0, #c97a12 7px, transparent 7.5px) 0 0 / 20px 10px repeat-x; }
      .pitchside_pies::before { top: 0; } .pitchside_pies::after { bottom: 0; transform: scaleY(-1); }
      .pitchside_pies .name { font-weight: 900; font-size: 44px; color: #4a2408; letter-spacing: 0.04em; }
      .pitchside_pies .tag { font-weight: 800; font-size: 19px; letter-spacing: 0.16em; color: #fff8e6; background: #b5520e; padding: 6px 12px 4px; border-radius: 4px; }`,
    html: () =>
      `${icons.pie('#b5520e', '#ffe7a8')}<span class="cap name">Pitchside Pies</span><span class="sp"></span><span class="cap tag">Baked fresh for match day</span><span class="sp"></span>${icons.pie('#b5520e', '#ffe7a8')}`,
  },
  {
    name: 'roastline',
    css: `.roastline { background: #eedcc4; gap: 14px; padding: 0 30px; }
      .roastline::before, .roastline::after { content: ''; position: absolute; left: 0; right: 0; height: 5px; background: #3a2316; }
      .roastline::before { top: 0; } .roastline::after { bottom: 0; }
      .roastline .name { font-weight: 900; font-size: 44px; color: #2c190e; letter-spacing: 0.06em; }
      .roastline .coffee { font-weight: 800; font-size: 26px; color: #9a4c17; letter-spacing: 0.32em; }
      .roastline .tag { font-weight: 800; font-size: 19px; letter-spacing: 0.16em; color: #fff3e2; background: #3a2316; padding: 7px 14px 5px; border-radius: 4px; }`,
    html: () => {
      const unit = `${icons.bean('#2c190e', '#eedcc4')}<span class="cap name">Roastline</span><span class="cap coffee">Coffee</span>`;
      return `${unit}<span class="sp"></span><span class="cap tag">Fuel for the full ninety</span><span class="sp"></span>${icons.bean('#9a4c17', '#eedcc4')}`;
    },
  },
  {
    name: 'brightfield',
    css: `.brightfield { background: #ffffff; gap: 12px; padding: 0 30px; }
      .brightfield::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 7px; background: linear-gradient(90deg, #f5a800, #f5a800 50%, #0d7a40 50%); }
      .brightfield .name { font-weight: 900; font-size: 44px; color: #0d7a40; letter-spacing: 0.03em; }
      .brightfield .energy { font-weight: 900; font-size: 44px; color: #f5a800; letter-spacing: 0.03em; }
      .brightfield .tag { font-weight: 800; font-size: 19px; letter-spacing: 0.16em; color: #3c4a43; }`,
    html: () =>
      `${icons.sun('#f5a800', '#f5a800')}<span class="cap name">Brightfield</span><span class="cap energy">Energy</span><span class="sp"></span><span class="cap tag">Powered by sun &amp; wind</span>${icons.turbine('#0d7a40')}${icons.turbine('#0d7a40')}`,
  },
  {
    name: 'temporis',
    css: `.temporis { background: radial-gradient(60% 140% at 50% 50%, #1f1c17 0%, #0a0a0b 100%); gap: 16px; padding: 0 40px; }
      .temporis .name { font-weight: 700; font-size: 36px; letter-spacing: 0.34em; background: linear-gradient(180deg, #fbe7a9, #c99a3d); -webkit-background-clip: text; background-clip: text; color: transparent; }
      .temporis .tag { font-weight: 700; font-size: 15px; letter-spacing: 0.26em; color: #e9e3d6; }`,
    html: () => {
      const watch = icons.watch('#e2bc63', '#151310');
      return `${watch}<span class="cap name">Temporis</span><span class="sp"></span><span class="cap tag">Every second counts</span><span class="sp"></span><span class="cap name">Temporis</span>${watch}`;
    },
  },
  {
    name: 'first_touch',
    css: `.first_touch { background: linear-gradient(180deg, #e0303f, #c41f30); gap: 14px; padding: 0 30px; }
      .first_touch .name { font-weight: 900; font-size: 44px; color: #fff; letter-spacing: 0.04em; }
      .first_touch .found { font-weight: 700; font-size: 24px; color: #ffd5d9; letter-spacing: 0.3em; }
      .first_touch .tag { font-weight: 800; font-size: 19px; letter-spacing: 0.16em; color: #c41f30; background: #fff; padding: 7px 14px 5px; border-radius: 99px; }`,
    html: () =>
      `${icons.heartBall('#fff', '#e0303f')}<span class="cap name">First Touch</span><span class="cap found">Foundation</span><span class="sp"></span><span class="cap tag">Every kid gets a game</span><span class="sp"></span>${icons.heartBall('#fff', '#e0303f')}`,
  },
  {
    name: 'football_career',
    css: `.football_career { background: linear-gradient(180deg, ${C.bgElev} 0%, ${C.bg} 100%); gap: 16px; padding-right: 28px; }
      .football_career .block { height: 64px; width: 96px; background: linear-gradient(180deg, ${C.accent}, ${C.accentStrong}); clip-path: polygon(0 0, 100% 0, 72% 100%, 0 100%); display: grid; place-items: center; padding-right: 22px; }
      .football_career .wm { display: grid; line-height: 0.86; }
      .football_career .top { font-weight: 800; font-size: 15px; letter-spacing: 0.62em; color: ${C.accent}; padding-left: 0.1em; }
      .football_career .main { font-weight: 900; font-size: 40px; letter-spacing: 0.02em; background: linear-gradient(180deg, #fff 40%, #b5d8c3 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
      .football_career .tag { font-weight: 800; font-size: 18px; letter-spacing: 0.08em; color: ${C.gold}; }`,
    html: () => {
      const wm = `<span class="wm"><span class="cap top">Football</span><span class="cap main">Career</span></span>`;
      return `<span class="block">${icons.ball(19, '#fff', C.bg, 'fcb')}</span>${wm}<span class="sp"></span><span class="cap tag">Live the life of a professional footballer</span><span class="sp"></span>${wm}`;
    },
  },
  {
    name: 'mandarina_games',
    css: `.mandarina_games { background: linear-gradient(90deg, #ff7a00 0%, #ff9d1a 100%); gap: 12px; padding: 0 30px; }
      .mandarina_games::before { content: ''; position: absolute; inset: 0; background: radial-gradient(circle at 20px 32px, rgba(255,255,255,0.14) 6px, transparent 6.5px) 0 0 / 40px 64px; }
      .mandarina_games > * { position: relative; }
      .mandarina_games .name { font-weight: 900; font-size: 44px; color: #fff; letter-spacing: 0.04em; text-shadow: 0 3px 0 rgba(150, 60, 0, 0.35); }
      .mandarina_games .games { font-weight: 800; font-size: 44px; color: #3b1c02; letter-spacing: 0.04em; }
      .mandarina_games .tag { font-weight: 800; font-size: 19px; letter-spacing: 0.18em; color: #fff; background: #3b1c02; padding: 7px 14px 5px; border-radius: 99px; }`,
    html: () =>
      `${icons.mandarin(21, '#fff7ec', 'mg1')}<span class="cap name">Mandarina</span><span class="cap games">Games</span><span class="sp"></span><span class="cap tag">Freshly squeezed fun</span><span class="sp"></span>${icons.mandarin(21, '#fff7ec', 'mg2')}`,
  },
];

export const adboards = boards.map((b) => ({
  path: `textures/adboards/ad_${b.name}.png`,
  width: W,
  height: H,
  css: BASE_CSS + b.css,
  html: `<div class="board ${b.name}">${b.html()}</div>`,
}));
