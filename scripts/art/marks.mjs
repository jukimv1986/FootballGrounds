// Logos, the ball (menu sprite + in-game texture), the loading-screen chalk mask and the
// input-device pictures of the controller-select screen.
import { C, mandarinIcon } from './common.mjs';

/**
 * The Football Career ball design, shared by the menu sprite and the in-game ball texture:
 * twelve three-bladed swirls (one per icosahedron vertex) in pitch green with a gold rim,
 * on white, with the twelve-panel seams in light grey.
 * ballAlbedo(x, y, z) -> [r, g, b] for a unit direction.
 */
export const BALL_PATTERN_JS = `
const PHI = (1 + Math.sqrt(5)) / 2;
const ICO = [[0,1,PHI],[0,-1,PHI],[0,1,-PHI],[0,-1,-PHI],[1,PHI,0],[-1,PHI,0],[1,-PHI,0],[-1,-PHI,0],[PHI,0,1],[-PHI,0,1],[PHI,0,-1],[-PHI,0,-1]]
  .map((v) => { const l = Math.hypot(...v); return v.map((c) => c / l); });
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const BASIS = ICO.map((v) => {
  // tangent towards the first neighbour (edge direction), so every star is aligned the same way
  const n = ICO.find((w) => w !== v && dot3(v, w) > 0.4);
  const d = dot3(n, v);
  let t1 = [n[0] - v[0] * d, n[1] - v[1] * d, n[2] - v[2] * d];
  const l = Math.hypot(...t1); t1 = t1.map((c) => c / l);
  const t2 = [v[1] * t1[2] - v[2] * t1[1], v[2] * t1[0] - v[0] * t1[2], v[0] * t1[1] - v[1] * t1[0]];
  return [t1, t2];
});
const BALL = { white: [244, 246, 242], seam: [196, 204, 198], green: [14, 92, 55], green2: [34, 184, 106], gold: [242, 193, 78] };
function ballAlbedo(x, y, z) {
  const p = [x, y, z];
  let best = -2, second = -2, bi = 0;
  for (let i = 0; i < 12; i++) { const d = dot3(p, ICO[i]); if (d > best) { second = best; best = d; bi = i; } else if (d > second) second = d; }
  const d = Math.acos(Math.min(1, best));
  const [t1, t2] = BASIS[bi];
  const phi = Math.atan2(dot3(p, t2), dot3(p, t1));
  // three curved blades per panel
  const arm = Math.pow(Math.max(0, Math.cos(3 * phi + d * 9)), 0.35);
  const R = 0.1 + 0.4 * arm;
  if (d < R - 0.05) { const t = Math.min(1, d / 0.42); return BALL.green.map((c, k) => c + (BALL.green2[k] - c) * t); }
  if (d < R) return BALL.gold;
  // seams: where the two nearest centres are (nearly) equally far away
  if (Math.acos(Math.min(1, second)) - d < 0.018) return BALL.seam;
  return BALL.white;
}
`;

// ------------------------------------------------------------------ broadcast mark (scoreboard)

const tvlogo = {
  path: 'menu/tvlogo.png',
  width: 256,
  height: 128,
  transparent: true,
  html: `<svg width="256" height="128" viewBox="0 0 256 128">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.accent}"/><stop offset="1" stop-color="${C.accentStrong}"/></linearGradient>
      <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#000" flood-opacity="0.45"/></filter>
    </defs>
    <g filter="url(#s)" font-family="FC Caps" text-anchor="middle">
      <path d="M14 6 H 118 Q 128 6 126 16 L 116 82 Q 114 92 104 92 H 6 Q -4 92 -2 82 L 4 16 Q 6 6 14 6 Z" transform="translate(6 0)" fill="url(#g)"/>
      <text x="66" y="77" font-size="78" font-weight="900" fill="${C.accentInk}" letter-spacing="1">FC</text>
      <text x="190" y="80" font-size="88" font-weight="900" fill="#fff" letter-spacing="2">TV</text>
      <rect x="140" y="88" width="102" height="5" rx="2.5" fill="${C.gold}"/>
      <text x="128" y="121" font-size="21" font-weight="800" fill="#fff" letter-spacing="5.6">FOOTBALL CAREER</text>
    </g>
  </svg>`,
};

// ------------------------------------------------------------------ generic competition mark

function star(cx, cy, r, fill) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(2)},${(cy + Math.sin(a) * rr).toFixed(2)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
}

const league = {
  path: 'menu/league.png',
  width: 128,
  height: 128,
  transparent: true,
  html: `<svg width="128" height="128" viewBox="0 0 128 128">
    <defs>
      <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset="0.55" stop-color="${C.gold}"/><stop offset="1" stop-color="#c8901f"/></linearGradient>
      <radialGradient id="bg" cx="0.5" cy="0.35" r="0.7"><stop offset="0" stop-color="#1d7a4b"/><stop offset="1" stop-color="#0b3d25"/></radialGradient>
    </defs>
    <circle cx="64" cy="64" r="61" fill="url(#gold)"/>
    <circle cx="64" cy="64" r="55" fill="url(#bg)"/>
    <circle cx="64" cy="64" r="50" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="1.5"/>
    <!-- cup -->
    <path d="M42 34 H 86 V 44 C 86 62, 76 72, 64 74 C 52 72, 42 62, 42 44 Z" fill="url(#gold)"/>
    <path d="M42 39 C 30 39, 29 56, 45 60" fill="none" stroke="url(#gold)" stroke-width="5" stroke-linecap="round"/>
    <path d="M86 39 C 98 39, 99 56, 83 60" fill="none" stroke="url(#gold)" stroke-width="5" stroke-linecap="round"/>
    <path d="M59 73 H 69 L 71 86 H 57 Z" fill="url(#gold)"/>
    <rect x="49" y="86" width="30" height="7" rx="2" fill="url(#gold)"/>
    <rect x="45" y="93" width="38" height="7" rx="2" fill="url(#gold)"/>
    <path d="M50 38 V 48 C 50 58, 55 64, 60 67" fill="none" stroke="#fff" stroke-opacity="0.45" stroke-width="3" stroke-linecap="round"/>
    ${star(64, 21, 6.5, '#fff')}${star(46, 25, 4.5, '#fff')}${star(82, 25, 4.5, '#fff')}
  </svg>`,
};

// ------------------------------------------------------------------ studio logo (title screen credit)

const title01 = {
  path: 'menu/main/title01.png',
  width: 512,
  height: 180,
  transparent: true,
  css: `.logo { position: absolute; inset: 0; display: flex; align-items: center; gap: 18px; padding-left: 8px; font-family: 'FC Caps'; }
    .logo .txt { display: grid; line-height: 0.84; }
    .logo .name { font-weight: 900; font-size: 74px; color: #fff4e6; letter-spacing: 0.01em; }
    .logo .games { font-weight: 800; font-size: 33px; color: #ff9a1f; letter-spacing: 0.62em; padding-left: 0.08em; }
    .logo .rule { display: block; height: 5px; width: 100%; margin-top: 12px; border-radius: 3px; background: linear-gradient(90deg, #ff9a1f, rgba(255, 154, 31, 0)); }`,
  html: `<div class="logo">
    <svg width="136" height="150" viewBox="-68 -82 136 150">${mandarinIcon(58, { id: 'tm' })}</svg>
    <div class="txt"><span class="name">Mandarina</span><span class="games">Games</span><span class="rule"></span></div>
  </div>`,
};

// ------------------------------------------------------------------ menu ball sprite (credits, loading spinner)

const menuBall = {
  path: 'menu/credits/ball.png',
  width: 200,
  height: 200,
  transparent: true,
  html: `<canvas id="c" width="200" height="200"></canvas>`,
  script: `${BALL_PATTERN_JS}
async function draw() {
  const W = 200, R = 96, SS = 4, cx = 100, cy = 100;
  const ctx = document.getElementById('c').getContext('2d');
  const img = ctx.createImageData(W, W);
  // object orientation: tilt so a star sits up and to the left of centre
  const ax = 0.42, ay = -0.55, az = 0.2;
  const rot = (v) => {
    let [x, y, z] = v;
    [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
    [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
    [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
    return [x, y, z];
  };
  const L = [-0.48, 0.62, 0.62]; const ll = Math.hypot(...L); L.forEach((c, i) => (L[i] = c / ll));
  const Hv = [L[0], L[1], L[2] + 1]; const hl = Math.hypot(...Hv); Hv.forEach((c, i) => (Hv[i] = c / hl));
  for (let py = 0; py < W; py++) for (let px = 0; px < W; px++) {
    let r = 0, g = 0, b = 0, cov = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const x = (px + (sx + 0.5) / SS - cx) / R, y = -(py + (sy + 0.5) / SS - cy) / R;
      const rr = x * x + y * y;
      if (rr > 1) continue;
      const z = Math.sqrt(1 - rr);
      const al = ballAlbedo(...rot([x, y, z]));
      const diff = Math.max(0, x * L[0] + y * L[1] + z * L[2]);
      const spec = Math.pow(Math.max(0, x * Hv[0] + y * Hv[1] + z * Hv[2]), 60) * 0.55;
      const rim = 0.72 + 0.28 * Math.pow(z, 0.5);
      const bounce = Math.max(0, -y) * 0.12; // green light bouncing off the pitch
      const sh = (0.32 + 0.78 * diff) * rim;
      r += Math.min(255, al[0] * sh + 255 * spec + 30 * bounce);
      g += Math.min(255, al[1] * sh + 255 * spec + 120 * bounce);
      b += Math.min(255, al[2] * sh + 255 * spec + 60 * bounce);
      cov++;
    }
    const i = (py * W + px) * 4;
    if (cov) { img.data[i] = r / cov; img.data[i + 1] = g / cov; img.data[i + 2] = b / cov; img.data[i + 3] = (255 * cov) / (SS * SS); }
  }
  ctx.putImageData(img, 0, 0);
}`,
};

// ------------------------------------------------------------------ in-game ball texture

// objects/balls/generic.ase maps the sphere with a cylindrical equal-area projection:
// v = (z + 1) / 2, u = atan2(-x, y) / 2pi (measured from +y towards -x).
const ballTexture = {
  path: 'objects/balls/ball.jpg',
  width: 256,
  height: 256,
  format: 'jpeg',
  quality: 92,
  html: `<canvas id="c" width="256" height="256"></canvas>`,
  script: `${BALL_PATTERN_JS}
async function draw() {
  const W = 256, H = 256, SS = 3;
  const ctx = document.getElementById('c').getContext('2d');
  const img = ctx.createImageData(W, H);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const u = (px + (sx + 0.5) / SS) / W, v = 1 - (py + (sy + 0.5) / SS) / H;
      const z = 2 * v - 1, s = Math.sqrt(Math.max(0, 1 - z * z)), a = 2 * Math.PI * u;
      const c = ballAlbedo(-Math.sin(a) * s, Math.cos(a) * s, z);
      r += c[0]; g += c[1]; b += c[2];
    }
    const i = (py * W + px) * 4, n = SS * SS;
    img.data[i] = r / n; img.data[i + 1] = g / n; img.data[i + 2] = b / n; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}`,
};

// ------------------------------------------------------------------ loading screen chalk mask

// Used as a CSS mask (only the alpha matters) behind the match loading screen: a chalk
// tactics-board sketch of runs, passes and markers.
const loadingMask = {
  path: 'menu/main/loading01.png',
  width: 1280,
  height: 1024,
  transparent: true,
  html: `<canvas id="c" width="1280" height="1024"></canvas>`,
  script: `
async function draw() {
  const ctx = document.getElementById('c').getContext('2d');
  const rng = makeRng(1904);
  // chalk: many short, slightly jittered, semi-transparent dabs along the path
  function chalkPath(pts, width, { dash = 0, gap = 0 } = {}) {
    let along = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.ceil(len / 1.5);
      for (let s = 0; s < steps; s++, along += len / steps) {
        if (dash && along % (dash + gap) > dash) continue;
        const t = s / steps, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        for (let k = 0; k < 3; k++) {
          const ox = rng.gauss() * width * 0.28, oy = rng.gauss() * width * 0.28;
          ctx.globalAlpha = rng(0.05, 0.22) * (rng() < 0.08 ? 0.2 : 1);
          ctx.beginPath(); ctx.arc(x + ox, y + oy, rng(0.6, 1.6) * width * 0.22, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }
  const bezier = (p0, p1, p2, p3, n = 80) => Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t;
    return [u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0], u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1]];
  });
  const circle = (cx, cy, r, from = 0, to = Math.PI * 2, n = 90) => Array.from({ length: n + 1 }, (_, i) => {
    const a = from + (to - from) * (i / n) + rng(-0.01, 0.01);
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
  function arrowHead(pts, size, width) {
    const [x1, y1] = pts[pts.length - 1], [x0, y0] = pts[pts.length - 6];
    const a = Math.atan2(y1 - y0, x1 - x0);
    for (const s of [-1, 1]) chalkPath([[x1, y1], [x1 - Math.cos(a + s * 0.5) * size, y1 - Math.sin(a + s * 0.5) * size]], width);
  }
  const cross = (x, y, r, w) => { chalkPath([[x - r, y - r], [x + r, y + r]], w); chalkPath([[x + r, y - r], [x - r, y + r]], w); };
  ctx.fillStyle = '#fff';

  // pitch hints: halfway line + centre circle arc on the right
  chalkPath([[1040, 90], [1040, 934]], 9);
  chalkPath(circle(1040, 512, 150, Math.PI * 0.5, Math.PI * 1.5), 9);
  // our players (O) and their runs
  const os = [[250, 300], [210, 560], [380, 760], [470, 450], [600, 640]];
  for (const [x, y] of os) chalkPath(circle(x, y, 34), 12);
  // opponents (X)
  for (const [x, y] of [[760, 300], [870, 610], [720, 760], [950, 790]]) cross(x, y, 28, 12);
  // the passing move
  let p = bezier([290, 280], [420, 180], [600, 190], [700, 250]); chalkPath(p, 11, { dash: 26, gap: 18 }); arrowHead(p, 34, 11);
  p = bezier([505, 430], [600, 380], [660, 420], [760, 420]); chalkPath(p, 11); arrowHead(p, 34, 11);
  p = bezier([250, 580], [330, 700], [470, 860], [640, 870]); chalkPath(p, 11, { dash: 26, gap: 18 }); arrowHead(p, 34, 11);
  // the decisive run, a big sweeping curve
  p = bezier([420, 790], [640, 820], [820, 640], [980, 420]); chalkPath(p, 16); arrowHead(p, 50, 16);
  p = bezier([635, 615], [700, 560], [760, 600], [820, 610]); chalkPath(p, 9, { dash: 18, gap: 14 });
  // a scribbled ball at the end of the run
  chalkPath(circle(1000, 380, 16), 9);
}`,
};

// ------------------------------------------------------------------ input devices (controller select)

const controller = {
  path: 'menu/controller/controller_small.png',
  width: 300,
  height: 200,
  transparent: true,
  html: `<svg width="300" height="200" viewBox="0 0 300 200">
    <defs>
      <linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f7f4"/><stop offset="0.6" stop-color="#d3ddd7"/><stop offset="1" stop-color="#9fb0a6"/></linearGradient>
      <linearGradient id="face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
      <radialGradient id="stick" cx="0.4" cy="0.35" r="0.7"><stop offset="0" stop-color="#4a5852"/><stop offset="1" stop-color="#151c18"/></radialGradient>
      <filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#000" flood-opacity="0.45"/></filter>
    </defs>
    <g filter="url(#sh)">
      <path d="M78 34 C 100 26, 200 26, 222 34 C 252 44, 270 84, 284 136 C 294 172, 274 192, 252 184 C 232 176, 218 150, 200 140 C 180 132, 120 132, 100 140 C 82 150, 68 176, 48 184 C 26 192, 6 172, 16 136 C 30 84, 48 44, 78 34 Z" fill="url(#body)" stroke="#7d8f85" stroke-width="2"/>
    </g>
    <path d="M84 42 C 110 35, 190 35, 216 42 C 232 47, 242 58, 248 70 C 200 58, 100 58, 52 70 C 58 58, 68 47, 84 42 Z" fill="url(#face)"/>
    <path d="M70 34 C 82 26, 100 24, 112 26 L 108 32 C 96 31, 84 33, 74 38 Z M230 34 C 218 26, 200 24, 188 26 L 192 32 C 204 31, 216 33, 226 38 Z" fill="#7d8f85"/>
    <!-- d-pad -->
    <g transform="translate(78 88)" fill="#26302b">
      <rect x="-9" y="-26" width="18" height="52" rx="4"/><rect x="-26" y="-9" width="52" height="18" rx="4"/>
      <circle r="5" fill="#3a4741"/>
    </g>
    <!-- face buttons -->
    <g transform="translate(222 88)">
      <circle cx="0" cy="-20" r="11" fill="${C.accent}"/><circle cx="20" cy="0" r="11" fill="#26302b"/><circle cx="-20" cy="0" r="11" fill="#26302b"/><circle cx="0" cy="20" r="11" fill="#26302b"/>
      <circle cx="-3" cy="-23" r="4" fill="#fff" fill-opacity="0.45"/>
    </g>
    <!-- sticks -->
    <g transform="translate(118 132)"><circle r="23" fill="#9fb0a6"/><circle r="19" fill="url(#stick)"/><circle r="11" fill="none" stroke="#5d6c65" stroke-width="2"/></g>
    <g transform="translate(182 132)"><circle r="23" fill="#9fb0a6"/><circle r="19" fill="url(#stick)"/><circle r="11" fill="none" stroke="#5d6c65" stroke-width="2"/></g>
    <!-- centre -->
    <rect x="128" y="80" width="16" height="8" rx="4" fill="#5d6c65"/><rect x="156" y="80" width="16" height="8" rx="4" fill="#5d6c65"/>
    <circle cx="150" cy="104" r="8" fill="#26302b"/><circle cx="150" cy="104" r="3.5" fill="${C.accent}"/>
  </svg>`,
};

function keyboardHtml() {
  const rows = [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    [1.5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5],
    [1.8, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.2],
    [2.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.7],
    [1.3, 1.3, 1.3, 6.2, 1.3, 1.3, 1.3, 1.3],
  ];
  // highlight W A S D (row 1 col 2, row 2 cols 1-3) and the space bar
  const hot = new Set(['1-2', '2-1', '2-2', '2-3', '4-3']);
  const unit = 15;
  let html = '';
  rows.forEach((row, r) => {
    let x = 0;
    row.forEach((w, c) => {
      html += `<i class="${hot.has(`${r}-${c}`) ? 'hot' : ''}" style="left:${(x * unit).toFixed(1)}px;top:${r * unit}px;width:${(w * unit - 3).toFixed(1)}px"></i>`;
      x += w;
    });
  });
  // arrow keys block
  const ax = 15.4 * unit;
  for (const [x, y] of [[1, 3], [0, 4], [1, 4], [2, 4]]) html += `<i class="hot" style="left:${ax + x * unit}px;top:${y * unit}px;width:${unit - 3}px"></i>`;
  return html;
}

const keyboard = {
  path: 'menu/controller/keyboard_small.png',
  width: 300,
  height: 200,
  transparent: true,
  css: `.scene { position: absolute; inset: 0; perspective: 520px; perspective-origin: 50% 0%; }
    .kb { position: absolute; left: 14px; top: 50px; width: 272px; height: 104px; border-radius: 12px; transform: rotateX(42deg); transform-origin: 50% 100%;
      background: linear-gradient(180deg, #34413b, #1b2420); box-shadow: 0 3px 0 #0e1411, 0 7px 0 #0b100d, 0 18px 22px rgba(0, 0, 0, 0.55); }
    .keys { position: absolute; left: 11px; top: 13px; }
    .keys i { position: absolute; height: 12px; border-radius: 3px; background: linear-gradient(180deg, #f4f8f5, #c9d3cd); box-shadow: 0 2px 0 #8a9a91; }
    .keys i.hot { background: linear-gradient(180deg, #6ff0a6, ${C.accentStrong}); box-shadow: 0 2px 0 #137a45; }`,
  html: `<div class="scene"><div class="kb"><div class="keys">${keyboardHtml()}</div></div></div>`,
};

export const marks = [tvlogo, league, title01, menuBall, ballTexture, loadingMask, controller, keyboard];
