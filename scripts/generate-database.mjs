// Generates the shipped team database: public/data/databases/default/database.json and every image
// it references (league logos, club crests, home/away kit textures), plus template_kit.png, the UV
// guide of a kit texture.
//
// All leagues, clubs and players are fictional and defined here. The squads' football data
// (positions, ages, skill profiles, appearance, formations, tactics) is read from the existing
// database.json and written back unchanged, so the script only (re)writes identities: rerunning it
// is idempotent, and editing a club below then rerunning updates the JSON and its images together.
//
// Player names come from the career mode name pools (src/career/core/data/names.ts), picked so that
// every surname matches the nationality career mode gives that player (dbPlayerNation in
// src/career/core/world.ts) and fits his skin tone. Kits are painted with the career kit painter
// (src/career/engine/kits.ts) so database clubs look like generated career clubs; crests and league
// logos are drawn below. The career modules are loaded through a Vite dev server (in Node for the
// names, in headless Chromium via Playwright for the canvas painting).
//
//   node scripts/generate-database.mjs
//   CHROMIUM_PATH=/path/to/chrome node scripts/generate-database.mjs   (a browser other than Playwright's)
//
// Afterwards run `node scripts/build-manifest.mjs` (npm run assets does both) when files were added
// or removed.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DB_DIR = join(ROOT, 'public', 'data', 'databases', 'default');
const DB_FILE = join(DB_DIR, 'database.json');

// ----- identities

const REGIONS = [{ id: 1, name: 'Europe' }];

const COUNTRIES = [
  { id: 1, region_id: 1, name: 'England' },
  { id: 2, region_id: 1, name: 'Germany' },
  { id: 3, region_id: 1, name: 'Holland' },
  { id: 4, region_id: 1, name: 'Spain' },
];

/** logo: colors [field, ink], emblem drawn by drawLeagueLogo, two text lines */
const LEAGUES = [
  { id: 1, country: 1, name: 'Sovereign League', file: 'sovereignleague', logo: { colors: [[26, 46, 112], [240, 196, 80]], emblem: 'crown', lines: ['SOVEREIGN', 'LEAGUE'] } },
  { id: 2, country: 2, name: 'Adlerliga', file: 'adlerliga', logo: { colors: [[30, 30, 36], [232, 200, 96]], emblem: 'eagle', lines: ['ADLER', 'LIGA'] } },
  { id: 3, country: 3, name: 'Polderliga', file: 'polderliga', logo: { colors: [[232, 104, 20], [255, 255, 255]], emblem: 'windmill', lines: ['POLDER', 'LIGA'] } },
  { id: 4, country: 4, name: 'Liga Dorada', file: 'ligadorada', logo: { colors: [[140, 22, 40], [246, 198, 54]], emblem: 'sun', lines: ['LIGA', 'DORADA'] } },
];

const WHITE = [244, 244, 240];

/**
 * Database team ids (and their leagues) are kept from the first version of the database, so
 * settings that remember a team id stay valid.
 *   colors: [primary, secondary] (team color1/color2: radar, scoreboard, menus)
 *   kits: home and away, as career KitDesigns (pattern: see KitPattern in src/career/core/types.ts)
 *   crest: shape and emblem for drawCrest (the crest carries the short name)
 */
const CLUBS = [
  {
    id: 1, league: 3, name: 'SC Lindewaard', short: 'LWD', file: 'lindewaard',
    colors: [[0, 128, 128], [255, 255, 255]],
    kits: [
      { shirt: [0, 128, 128], trim: WHITE, shorts: WHITE, socks: [0, 128, 128], pattern: 'sash', sponsor: 'Lumen Tech' },
      { shirt: WHITE, trim: [0, 128, 128], shorts: [0, 128, 128], socks: WHITE, pattern: 'pinstripes', sponsor: 'Lumen Tech' },
    ],
    crest: { shape: 'heater', emblem: 'linden' },
  },
  {
    id: 2, league: 1, name: 'Ravensbury Athletic', short: 'RAV', file: 'ravensbury',
    colors: [[22, 34, 84], [128, 192, 236]],
    kits: [
      { shirt: [22, 34, 84], trim: [128, 192, 236], shorts: WHITE, socks: [22, 34, 84], pattern: 'pinstripes', sponsor: 'Aurum Bank' },
      { shirt: [128, 192, 236], trim: [22, 34, 84], shorts: [22, 34, 84], socks: [128, 192, 236], pattern: 'sleeves', sponsor: 'Aurum Bank' },
    ],
    crest: { shape: 'roundel', emblem: 'raven' },
  },
  {
    id: 3, league: 4, name: 'CD Montealto', short: 'MTA', file: 'montealto',
    colors: [[26, 26, 30], [224, 174, 54]],
    kits: [
      { shirt: [26, 26, 30], trim: [224, 174, 54], shorts: [26, 26, 30], socks: [26, 26, 30], pattern: 'sleeves', sponsor: 'Solaris Air' },
      { shirt: [224, 174, 54], trim: [26, 26, 30], shorts: [26, 26, 30], socks: [224, 174, 54], pattern: 'plain', sponsor: 'Solaris Air' },
    ],
    crest: { shape: 'iberian', emblem: 'mountain' },
  },
  {
    id: 4, league: 2, name: '1. FC Silberbach', short: 'SIL', file: 'silberbach',
    colors: [[98, 46, 150], [255, 255, 255]],
    kits: [
      { shirt: [98, 46, 150], trim: WHITE, shorts: WHITE, socks: [98, 46, 150], pattern: 'stripes', sponsor: 'Pioneer Motors' },
      { shirt: [34, 34, 40], trim: [150, 110, 210], shorts: [34, 34, 40], socks: [34, 34, 40], pattern: 'chevron', sponsor: 'Pioneer Motors' },
    ],
    crest: { shape: 'heater', emblem: 'brook' },
  },
  {
    id: 5, league: 2, name: 'SC Eichenfeld', short: 'EIC', file: 'eichenfeld',
    colors: [[124, 24, 54], [198, 202, 208]],
    kits: [
      { shirt: [124, 24, 54], trim: [198, 202, 208], shorts: [124, 24, 54], socks: [124, 24, 54], pattern: 'halves', sponsor: 'Northwind Energy' },
      { shirt: [214, 218, 222], trim: [124, 24, 54], shorts: [214, 218, 222], socks: [124, 24, 54], pattern: 'pinstripes', sponsor: 'Northwind Energy' },
    ],
    crest: { shape: 'roundel', emblem: 'oak' },
  },
  {
    id: 6, league: 1, name: 'Northmoor Rovers', short: 'NMR', file: 'northmoor',
    colors: [[18, 96, 58], [234, 186, 46]],
    kits: [
      { shirt: [18, 96, 58], trim: [234, 186, 46], shorts: WHITE, socks: [18, 96, 58], pattern: 'hoops', sponsor: 'Titan Tyres' },
      { shirt: [234, 186, 46], trim: [18, 96, 58], shorts: [18, 96, 58], socks: [234, 186, 46], pattern: 'plain', sponsor: 'Titan Tyres' },
    ],
    crest: { shape: 'notched', emblem: 'moor' },
  },
  {
    id: 7, league: 3, name: 'FC Kroondijk', short: 'KRO', file: 'kroondijk',
    colors: [[236, 112, 24], [22, 36, 76]],
    kits: [
      { shirt: [236, 112, 24], trim: [22, 36, 76], shorts: [22, 36, 76], socks: [236, 112, 24], pattern: 'chevron', sponsor: 'Harbour Freight' },
      { shirt: [22, 36, 76], trim: [236, 112, 24], shorts: [22, 36, 76], socks: [22, 36, 76], pattern: 'plain', sponsor: 'Harbour Freight' },
    ],
    crest: { shape: 'octagon', emblem: 'dike' },
  },
  {
    id: 8, league: 4, name: 'Villaserena CF', short: 'VSR', file: 'villaserena',
    colors: [[184, 80, 46], [240, 228, 202]],
    kits: [
      { shirt: [184, 80, 46], trim: [240, 228, 202], shorts: [240, 228, 202], socks: [184, 80, 46], pattern: 'plain', sponsor: 'Coral Cruises' },
      { shirt: [240, 228, 202], trim: [184, 80, 46], shorts: [184, 80, 46], socks: [240, 228, 202], pattern: 'sash', sponsor: 'Coral Cruises' },
    ],
    crest: { shape: 'iberian', emblem: 'tower' },
  },
];

/** full names never given to a database player: well-known real footballers the pools can spell */
const FAMOUS = new Set([
  'Kyle Walker', 'Luke Shaw', 'Callum Wilson', 'Harry Wilson', 'Danny Ward', 'Lewis Hall', 'Charlie Taylor', 'Jordan Henderson',
  'Timo Werner', 'Julian Brandt', 'Robin Koch', 'Marco Richter', 'Nico Schulz', 'Kevin Schmidt',
  'Luuk de Jong', 'Daan de Jong',
  'Sergio Ramos', 'Nacho Fernández', 'Marcos Alonso', 'Pau Torres', 'Pau López', 'Fermín López', 'Rodrigo Moreno', 'Rodrigo Hernández', 'Raúl García',
  'Rubén García', 'Borja Iglesias', 'Borja García', 'Diego López', 'Alberto Moreno', 'Javier Martínez', 'Jorge Molina', 'Víctor Ruiz', 'Víctor Gómez',
  'Sergio Gómez', 'Sergio Álvarez', 'Sergio García', 'Raúl Jiménez', 'Unai Gómez', 'Óscar Gil', 'Óscar Rodríguez', 'Óscar García', 'Adrián López', 'Álvaro González', 'Álvaro Fernández',
  'Rubén Blanco', 'Carlos Domínguez', 'Aitor Fernández', 'Jesús Vázquez', 'Alejandro Gómez',
  'Lautaro Martínez', 'Emiliano Martínez', 'Julián Álvarez', 'Nicolás González', 'Facundo Medina', 'Joaquín Correa', 'Lautaro Acosta',
  'Gabriel Barbosa', 'Tyler Adams', 'Wataru Endo', 'Ao Tanaka', 'Junya Ito', 'Hiroki Ito', 'Idrissa Gueye', 'Ismaïla Sarr', 'Pape Sarr', 'Ahmed Musa',
]);

// ----- career modules (names, nationality rule)

const server = await createServer({
  root: ROOT,
  configFile: false,
  appType: 'custom',
  logLevel: 'warn',
  server: { host: '127.0.0.1', port: 5291, strictPort: false, hmr: false },
});

try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const tables = JSON.parse(readFileSync(DB_FILE, 'utf-8'));
  const out = await buildTables(tables);
  const images = await paintImages(origin);
  writeOutput(out, images);
} finally {
  await server.close();
}

async function buildTables(tables) {
  const { NAME_POOLS, IMPORT_NATIONS } = await server.ssrLoadModule('/src/career/core/data/names.ts');
  const { COUNTRIES: CAREER_COUNTRIES } = await server.ssrLoadModule('/src/career/core/data/geography.ts');
  const { SKIN_WEIGHTS } = await server.ssrLoadModule('/src/career/core/players.ts');
  const { dbPlayerNation } = await server.ssrLoadModule('/src/career/core/world.ts');
  const { Rng } = await server.ssrLoadModule('/src/career/core/rng.ts');

  const teams = CLUBS.map((club) => {
    const old = tables.teams.find((t) => t.id === club.id);
    if (!old) throw new Error(`team ${club.id} missing from database.json (its squad data is kept from there)`);
    const league = LEAGUES.find((l) => l.id === club.league);
    return {
      id: club.id,
      league_id: club.league,
      name: club.name,
      logo_url: `images_teams/${league.file}/${club.file}_logo.png`,
      kit_url: `images_teams/${league.file}/${club.file}`,
      formation_xml: old.formation_xml,
      formation_factory_xml: old.formation_factory_xml,
      tactics_xml: old.tactics_xml,
      tactics_factory_xml: old.tactics_factory_xml,
      shortname: club.short,
      color1: club.colors[0].join(', '),
      color2: club.colors[1].join(', '),
    };
  });

  // names, club by club in formation order: about a third of a squad is foreign
  const players = tables.players.map((p) => ({ ...p }));
  const usedSurnames = new Set();
  for (const club of CLUBS) {
    const country = LEAGUES.find((l) => l.id === club.league).country;
    const home = CAREER_COUNTRIES.find((c) => c.dbCountryId === country).key;
    const rng = new Rng(`database:${club.file}`);
    const squad = players.filter((p) => p.team_id === club.id).sort((a, b) => a.formationorder - b.formationorder);
    if (squad.length !== 18) throw new Error(`${club.name}: expected 18 players, found ${squad.length}`);
    const usedFirst = new Set();
    for (const p of squad) {
      const fits = (nat) => (SKIN_WEIGHTS[nat] ?? SKIN_WEIGHTS.default)[p.skincolor - 1] >= 5;
      const imports = rng.shuffle([...IMPORT_NATIONS[home]]).filter(fits);
      const order = rng.chance(0.3) || !fits(home) ? [...imports, home] : [home, ...imports];
      let name = null;
      for (const nat of order) {
        const pool = NAME_POOLS[nat];
        for (const last of rng.shuffle([...pool.last])) {
          if (usedSurnames.has(last) || dbPlayerNation({ id: p.id, lastname: last }, home) !== nat) continue;
          const firsts = rng.shuffle([...pool.first]).filter((f) => !FAMOUS.has(`${f} ${last}`));
          const first = firsts.find((f) => !usedFirst.has(f)) ?? firsts[0];
          if (first) {
            name = { first, last, nat };
            break;
          }
        }
        if (name) break;
      }
      if (!name) throw new Error(`${club.name}: no name for player ${p.id}`);
      usedSurnames.add(name.last);
      usedFirst.add(name.first);
      p.firstname = name.first;
      p.lastname = name.last;
      console.log(`  ${club.short} ${String(p.formationorder).padStart(2)} ${name.nat} ${p.role.padEnd(16)} ${name.first} ${name.last}`);
    }
  }

  return {
    regions: REGIONS,
    countries: COUNTRIES,
    leagues: LEAGUES.map((l) => ({ id: l.id, country_id: l.country, name: l.name, logo_url: `images_competitions/${l.file}.png` })),
    teams,
    players,
  };
}

// ----- images (headless Chromium)

async function paintImages(origin) {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.route(`${origin}__generate`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><body></body>' }));
    await page.goto(`${origin}__generate`);
    const jobs = [
      ...LEAGUES.map((l) => ({ kind: 'league', file: `images_competitions/${l.file}.png`, spec: l.logo })),
      ...CLUBS.flatMap((c) => {
        const base = `images_teams/${LEAGUES.find((l) => l.id === c.league).file}/${c.file}`;
        return [
          { kind: 'crest', file: `${base}_logo.png`, spec: { ...c.crest, colors: c.colors, label: c.short } },
          { kind: 'kit', file: `${base}_kit_01.png`, spec: c.kits[0] },
          { kind: 'kit', file: `${base}_kit_02.png`, spec: c.kits[1] },
        ];
      }),
      { kind: 'template', file: 'template_kit.png', spec: {} },
    ];
    return await page.evaluate(paintInPage, jobs);
  } finally {
    await browser.close();
  }
}

function writeOutput(tables, images) {
  // the image folders are fully generated: clear them so renamed clubs leave nothing behind
  for (const dir of ['images_teams', 'images_competitions']) rmSync(join(DB_DIR, dir), { recursive: true, force: true });
  for (const [file, dataUrl] of Object.entries(images)) {
    const full = join(DB_DIR, file);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, Buffer.from(dataUrl.substring(dataUrl.indexOf(',') + 1), 'base64'));
  }
  writeFileSync(DB_FILE, JSON.stringify(tables, null, 1) + '\n', 'utf-8');
  const count = (dir) => (existsSync(join(DB_DIR, dir)) ? readdirSync(join(DB_DIR, dir), { recursive: true }).filter((f) => f.endsWith('.png')).length : 0);
  console.log(`database.json: ${tables.leagues.length} leagues, ${tables.teams.length} teams, ${tables.players.length} players; images: ${count('images_competitions')} league logos, ${count('images_teams')} club images`);
}

/**
 * Runs in the browser page: paints every job on a canvas and returns { file: png data URL }.
 * Self-contained (Playwright serialises it); kits come from the career kit painter.
 */
async function paintInPage(jobs) {
  const { paintKit } = await import('/src/career/engine/kits.ts');
  const fonts = [
    ['Alegreya Sans', 'AlegreyaSans-ExtraBold.ttf', '800'],
    ['Alegreya Sans SC', 'AlegreyaSansSC-Bold.ttf', '700'],
    ['Alegreya Sans SC', 'AlegreyaSansSC-ExtraBold.ttf', '800'],
    ['Alegreya Sans SC', 'AlegreyaSansSC-Black.ttf', '900'],
  ];
  for (const [family, file, weight] of fonts) document.fonts.add(await new FontFace(family, `url(/data/media/fonts/alegreya/${file})`, { weight }).load());

  const css = (c, a = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;
  const lum = (c) => (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  const ink = (c) => (lum(c) > 0.6 ? [24, 24, 30] : [250, 250, 250]);
  const distance = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const shade = (c, f) => c.map((v) => Math.round(Math.min(255, Math.max(0, f > 0 ? v + (255 - v) * f : v * (1 + f)))));

  function canvas(w, h) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    return [cv, cv.getContext('2d')];
  }

  function star(ctx, x, y, r, points = 5, inner = 0.45) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / points;
      const rr = i % 2 === 0 ? r : r * inner;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }

  function waves(ctx, x0, x1, y, amp, period, width) {
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 2) {
      const yy = y + Math.sin(((x - x0) / period) * Math.PI * 2) * amp;
      if (x === x0) ctx.moveTo(x, yy);
      else ctx.lineTo(x, yy);
    }
    ctx.stroke();
  }

  function text(ctx, s, x, y, size, color, outline, weight = 800, maxWidth = 100) {
    ctx.font = `${weight} ${size}px "Alegreya Sans SC", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (outline) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, size / 7);
      ctx.strokeStyle = css(outline);
      ctx.strokeText(s, x, y, maxWidth);
    }
    ctx.fillStyle = css(color);
    ctx.fillText(s, x, y, maxWidth);
  }

  // ---- crests (128x128)

  function crestPath(ctx, shape) {
    ctx.beginPath();
    switch (shape) {
      case 'roundel':
        ctx.arc(64, 64, 58, 0, Math.PI * 2);
        break;
      case 'octagon': {
        const c = 22;
        ctx.moveTo(10 + c, 8);
        ctx.lineTo(118 - c, 8);
        ctx.lineTo(118, 8 + c);
        ctx.lineTo(118, 120 - c);
        ctx.lineTo(118 - c, 120);
        ctx.lineTo(10 + c, 120);
        ctx.lineTo(10, 120 - c);
        ctx.lineTo(10, 8 + c);
        break;
      }
      case 'iberian':
        ctx.moveTo(16, 8);
        ctx.lineTo(112, 8);
        ctx.lineTo(112, 72);
        ctx.arc(64, 72, 48, 0, Math.PI);
        break;
      case 'notched':
        ctx.moveTo(14, 10);
        ctx.lineTo(50, 10);
        ctx.lineTo(64, 20);
        ctx.lineTo(78, 10);
        ctx.lineTo(114, 10);
        ctx.lineTo(114, 60);
        ctx.bezierCurveTo(114, 94, 92, 112, 64, 122);
        ctx.bezierCurveTo(36, 112, 14, 94, 14, 60);
        break;
      default: // heater
        ctx.moveTo(14, 8);
        ctx.lineTo(114, 8);
        ctx.lineTo(114, 58);
        ctx.bezierCurveTo(114, 92, 92, 112, 64, 122);
        ctx.bezierCurveTo(36, 112, 14, 92, 14, 58);
    }
    ctx.closePath();
  }

  function crestEmblem(ctx, emblem, c1, c2) {
    const fg = distance(c1, c2) > 150 ? c2 : ink(c1);
    ctx.fillStyle = css(fg);
    ctx.strokeStyle = css(fg);
    switch (emblem) {
      case 'linden': {
        // sash behind a heart-shaped linden leaf
        ctx.save();
        ctx.fillStyle = css(fg, 0.22);
        ctx.beginPath();
        ctx.moveTo(0, 18);
        ctx.lineTo(26, 0);
        ctx.lineTo(128, 102);
        ctx.lineTo(128, 128);
        ctx.lineTo(102, 128);
        ctx.lineTo(0, 44);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.beginPath();
        ctx.moveTo(64, 92);
        ctx.bezierCurveTo(30, 74, 30, 40, 50, 34);
        ctx.bezierCurveTo(58, 32, 63, 38, 64, 44);
        ctx.bezierCurveTo(65, 38, 70, 32, 78, 34);
        ctx.bezierCurveTo(98, 40, 98, 74, 64, 92);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = css(c1);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(64, 46);
        ctx.lineTo(64, 104);
        for (const [y, dx] of [[58, 14], [70, 16], [80, 12]]) {
          ctx.moveTo(64, y + 6);
          ctx.lineTo(64 - dx, y - 4);
          ctx.moveTo(64, y + 6);
          ctx.lineTo(64 + dx, y - 4);
        }
        ctx.stroke();
        ctx.strokeStyle = css(fg);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(64, 92);
        ctx.lineTo(64, 106);
        ctx.stroke();
        return { labelY: 24 };
      }
      case 'raven': {
        // inner ring and a raven in flight
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(64, 64, 46, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(22, 52);
        ctx.quadraticCurveTo(44, 36, 60, 56);
        ctx.lineTo(64, 50);
        ctx.lineTo(68, 56);
        ctx.quadraticCurveTo(84, 36, 106, 52);
        ctx.quadraticCurveTo(86, 50, 74, 66);
        ctx.lineTo(70, 78);
        ctx.lineTo(64, 74);
        ctx.lineTo(58, 78);
        ctx.lineTo(54, 66);
        ctx.quadraticCurveTo(42, 50, 22, 52);
        ctx.closePath();
        ctx.fill();
        // head and beak
        ctx.beginPath();
        ctx.arc(64, 50, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(62, 44);
        ctx.lineTo(64, 36);
        ctx.lineTo(66, 44);
        ctx.fill();
        return { labelY: 96 };
      }
      case 'mountain': {
        // sun over three peaks with snow caps
        ctx.beginPath();
        ctx.arc(64, 40, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(16, 92);
        ctx.lineTo(44, 54);
        ctx.lineTo(56, 68);
        ctx.lineTo(76, 42);
        ctx.lineTo(112, 92);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = css(c1);
        ctx.beginPath();
        ctx.moveTo(76, 48);
        ctx.lineTo(84, 59);
        ctx.lineTo(78, 56);
        ctx.lineTo(72, 61);
        ctx.lineTo(68, 56);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(16, 92, 96, 4);
        return { labelY: 106 };
      }
      case 'brook': {
        // two wavy bands (the silver brook) and a star
        waves(ctx, 18, 110, 74, 5, 30, 7);
        waves(ctx, 18, 110, 90, 5, 30, 7);
        star(ctx, 64, 32, 13);
        return { labelY: 54 };
      }
      case 'oak': {
        // oak tree: canopy of circles over a trunk
        ctx.fillRect(59, 58, 10, 26);
        ctx.beginPath();
        ctx.moveTo(52, 88);
        ctx.lineTo(76, 88);
        ctx.lineTo(70, 80);
        ctx.lineTo(58, 80);
        ctx.fill();
        for (const [x, y, r] of [[64, 32, 18], [46, 42, 14], [82, 42, 14], [52, 56, 13], [76, 56, 13], [64, 50, 14]]) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(64, 64, 50, 0, Math.PI * 2);
        ctx.stroke();
        return { labelY: 101, labelSize: 18 };
      }
      case 'moor': {
        // chevron of rolling hills under three stars
        ctx.beginPath();
        ctx.moveTo(14, 80);
        ctx.lineTo(64, 44);
        ctx.lineTo(114, 80);
        ctx.lineTo(114, 94);
        ctx.lineTo(64, 58);
        ctx.lineTo(14, 94);
        ctx.closePath();
        ctx.fill();
        star(ctx, 40, 30, 8);
        star(ctx, 64, 24, 8);
        star(ctx, 88, 30, 8);
        return { labelY: 104 };
      }
      case 'dike': {
        // crown over waves
        ctx.beginPath();
        ctx.moveTo(38, 58);
        ctx.lineTo(34, 30);
        ctx.lineTo(48, 42);
        ctx.lineTo(64, 24);
        ctx.lineTo(80, 42);
        ctx.lineTo(94, 30);
        ctx.lineTo(90, 58);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(38, 61, 52, 7);
        waves(ctx, 22, 106, 80, 4, 21, 5);
        waves(ctx, 22, 106, 92, 4, 21, 5);
        return { labelY: 106, labelSize: 16 };
      }
      case 'tower': {
        // castle tower with a gate
        ctx.fillRect(42, 40, 44, 52);
        for (let i = 0; i < 4; i++) ctx.fillRect(40 + i * 13, 30, 9, 12);
        ctx.fillRect(36, 90, 56, 6);
        ctx.fillStyle = css(c1);
        ctx.beginPath();
        ctx.moveTo(56, 92);
        ctx.lineTo(56, 74);
        ctx.arc(64, 74, 8, Math.PI, 0);
        ctx.lineTo(72, 92);
        ctx.fill();
        ctx.fillRect(50, 52, 6, 10);
        ctx.fillRect(72, 52, 6, 10);
        return { labelY: 20, labelSize: 16 };
      }
    }
    return { labelY: 100 };
  }

  function drawCrest(ctx, spec) {
    const [c1, c2] = spec.colors;
    const border = distance(c1, c2) > 150 ? c2 : ink(c1);
    ctx.clearRect(0, 0, 128, 128);
    crestPath(ctx, spec.shape);
    ctx.fillStyle = css(c1);
    ctx.fill();
    ctx.save();
    crestPath(ctx, spec.shape);
    ctx.clip();
    const layout = crestEmblem(ctx, spec.emblem, c1, c2);
    // gloss: light from the top, darker towards the point
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.55, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    ctx.restore();
    crestPath(ctx, spec.shape);
    ctx.lineWidth = 7;
    ctx.strokeStyle = css(border);
    ctx.stroke();
    crestPath(ctx, spec.shape);
    ctx.lineWidth = 2;
    ctx.strokeStyle = css(shade(c1, -0.45));
    ctx.stroke();
    const fg = distance(c1, c2) > 150 ? c2 : ink(c1);
    const size = layout.labelSize ?? 20;
    text(ctx, spec.label, 64, layout.labelY, size, fg, c1, 900, 70);
  }

  // ---- league logos (128x128)

  function leagueEmblem(ctx, emblem, fg, bg) {
    ctx.fillStyle = css(fg);
    ctx.strokeStyle = css(fg);
    switch (emblem) {
      case 'crown':
        ctx.beginPath();
        ctx.moveTo(34, 66);
        ctx.lineTo(28, 26);
        ctx.lineTo(48, 44);
        ctx.lineTo(64, 18);
        ctx.lineTo(80, 44);
        ctx.lineTo(100, 26);
        ctx.lineTo(94, 66);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(34, 70, 60, 8);
        ctx.fillStyle = css(bg);
        for (const x of [48, 64, 80]) {
          ctx.beginPath();
          ctx.arc(x, 58, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case 'eagle': {
        // spread wings made of feathers, head turned right
        for (const dir of [-1, 1]) {
          for (let i = 0; i < 5; i++) {
            ctx.beginPath();
            const x0 = 64 + dir * 8;
            const len = 44 - i * 6;
            const y0 = 34 + i * 9;
            ctx.moveTo(x0, y0);
            ctx.lineTo(x0 + dir * len, y0 - 12 + i * 3);
            ctx.lineTo(x0 + dir * (len - 6), y0 + 2);
            ctx.lineTo(x0, y0 + 7);
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.beginPath();
        ctx.ellipse(64, 52, 10, 22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(64, 26, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(70, 22);
        ctx.lineTo(80, 27);
        ctx.lineTo(70, 30);
        ctx.fill();
        // tail
        ctx.beginPath();
        ctx.moveTo(56, 70);
        ctx.lineTo(64, 84);
        ctx.lineTo(72, 70);
        ctx.fill();
        break;
      }
      case 'windmill': {
        // polder strips, the mill body and four sails
        ctx.fillStyle = css(fg, 0.35);
        ctx.fillRect(10, 72, 108, 6);
        ctx.fillStyle = css(fg);
        ctx.beginPath();
        ctx.moveTo(56, 76);
        ctx.lineTo(59, 44);
        ctx.lineTo(69, 44);
        ctx.lineTo(72, 76);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(56, 46);
        ctx.lineTo(64, 36);
        ctx.lineTo(72, 46);
        ctx.fill();
        ctx.save();
        ctx.translate(64, 42);
        ctx.rotate(Math.PI / 4);
        for (let i = 0; i < 4; i++) {
          ctx.rotate(Math.PI / 2);
          ctx.fillRect(-2, 0, 4, 34);
          ctx.strokeStyle = css(fg);
          ctx.lineWidth = 1.5;
          ctx.strokeRect(2, 10, 8, 24);
        }
        ctx.restore();
        break;
      }
      case 'sun': {
        ctx.save();
        ctx.translate(64, 46);
        for (let i = 0; i < 16; i++) {
          ctx.rotate(Math.PI / 8);
          ctx.beginPath();
          ctx.moveTo(-4, 22);
          ctx.lineTo(0, i % 2 ? 34 : 40);
          ctx.lineTo(4, 22);
          ctx.fill();
        }
        ctx.restore();
        ctx.beginPath();
        ctx.arc(64, 46, 19, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = css(bg);
        ctx.beginPath();
        ctx.arc(64, 46, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = css(fg);
        star(ctx, 64, 46, 8);
        break;
      }
    }
  }

  function drawLeagueLogo(ctx, spec) {
    const [bg, fg] = spec.colors;
    ctx.clearRect(0, 0, 128, 128);
    const r = 22;
    ctx.beginPath();
    ctx.roundRect(4, 4, 120, 120, r);
    const g = ctx.createLinearGradient(0, 4, 0, 124);
    g.addColorStop(0, css(shade(bg, 0.18)));
    g.addColorStop(1, css(shade(bg, -0.25)));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = css(fg, 0.85);
    ctx.beginPath();
    ctx.roundRect(9, 9, 110, 110, r - 5);
    ctx.stroke();
    leagueEmblem(ctx, spec.emblem, fg, bg);
    text(ctx, spec.lines[0], 64, 94, spec.lines[0].length > 7 ? 17 : 21, fg, null, 900, 100);
    text(ctx, spec.lines[1], 64, 110, 13, fg, null, 800, 90);
  }

  // ---- kit UV template: the regions the engine maps on the player model (see paintKit)

  function drawTemplate(ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.strokeStyle = 'rgba(80, 160, 110, 0.35)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 1024; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i + 0.5, 0);
      ctx.lineTo(i + 0.5, 1024);
      ctx.moveTo(0, i + 0.5);
      ctx.lineTo(1024, i + 0.5);
      ctx.stroke();
    }
    const shirt = [[0, 0], [512, 0], [512, 150], [415, 166], [404, 180], [404, 424], [108, 424], [108, 180], [97, 166], [0, 150]];
    const regions = [];
    for (const dx of [0, 512]) {
      ctx.beginPath();
      shirt.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y) : ctx.moveTo(x + dx, y)));
      ctx.closePath();
      ctx.fillStyle = 'rgba(205, 210, 215, 0.9)';
      ctx.fill();
      regions.push([dx ? 'shirt back' : 'shirt front', 256 + dx, 250], ['sleeve', 50 + dx, 80], ['sleeve', 462 + dx, 80]);
    }
    ctx.fillStyle = 'rgba(235, 238, 240, 0.95)';
    ctx.fillRect(100, 424, 312, 158);
    ctx.fillRect(612, 424, 312, 158);
    ctx.fillRect(0, 586, 272, 182);
    ctx.fillRect(280, 586, 272, 182);
    regions.push(['shorts front', 256, 503], ['shorts back', 768, 503], ['right sock', 136, 677], ['left sock', 416, 677]);
    ctx.fillStyle = 'rgba(30, 110, 60, 1)';
    ctx.font = '700 30px "Alegreya Sans SC", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [label, x, y] of regions) ctx.fillText(label, x, y);
    ctx.fillStyle = 'rgba(80, 160, 110, 0.9)';
    ctx.font = '700 22px "Alegreya Sans SC", Arial, sans-serif';
    ctx.fillText('kit texture uv template (1024 x 1024)', 768, 900);
  }

  const out = {};
  for (const job of jobs) {
    let cv;
    if (job.kind === 'kit') {
      const [c, ctx] = canvas(1024, 1024);
      paintKit(ctx, job.spec);
      cv = c;
    } else if (job.kind === 'template') {
      const [c, ctx] = canvas(1024, 1024);
      drawTemplate(ctx);
      cv = c;
    } else {
      const [c, ctx] = canvas(128, 128);
      if (job.kind === 'crest') drawCrest(ctx, job.spec);
      else drawLeagueLogo(ctx, job.spec);
      cv = c;
    }
    out[job.file] = cv.toDataURL('image/png');
  }
  return out;
}
