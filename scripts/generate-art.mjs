// Renders Football Career's own artwork (stadium ad boards, broadcast/scoreboard marks, menu
// backgrounds, the match ball texture, input-device pictures) into public/data/media/, and the
// link preview picture (Open Graph / Twitter card) into public/og-image.jpg.
//
//   npm run art                      # render everything
//   npm run art -- adboards title01  # only assets whose output path contains one of the words
//   npm run art -- og-image          # only the link preview picture
//   npm run art -- --out /tmp/art    # write into another folder (same relative paths) to preview
//
// Each asset is an HTML/SVG/canvas page rendered by headless Chromium (Playwright) and
// screenshotted at its exact pixel size. Only fonts shipped in the repo are used and all
// randomness is seeded, so the output is reproducible. Run `node scripts/build-manifest.mjs`
// afterwards if files were added or removed.
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { FONT_CSS, MEDIA, PAGE_HELPERS, PUBLIC } from './art/common.mjs';
import { adboards } from './art/adboards.mjs';
import { marks } from './art/marks.mjs';
import { scenes } from './art/scenes.mjs';
import { social } from './art/social.mjs';

/**
 * @typedef {object} Asset
 * @property {string} path      output path relative to public/data/media/ (or public/, see root)
 * @property {'media'|'public'} [root] 'public' for files served from the site root (default media)
 * @property {number} width
 * @property {number} height
 * @property {'png'|'jpeg'} [format]  default png
 * @property {number} [quality] jpeg quality
 * @property {boolean} [transparent] keep the page background transparent (png only)
 * @property {string} [css]
 * @property {string} [html]    markup placed inside #art (a width x height box)
 * @property {string} [script]  page script; may define async function draw()
 */

/** @type {Asset[]} */
const assets = [...adboards, ...marks, ...scenes, ...social];

const args = process.argv.slice(2);
let outRoot = MEDIA;
const filters = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') outRoot = args[++i].replace(/\/?$/, '/');
  else filters.push(args[i]);
}
const selected = filters.length ? assets.filter((a) => filters.some((f) => a.path.includes(f))) : assets;
if (selected.length === 0) {
  console.error('no asset matches ' + filters.join(', '));
  process.exit(1);
}

function pageHtml(a) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${FONT_CSS}
html, body { margin: 0; padding: 0; background: transparent; }
#art { position: relative; width: ${a.width}px; height: ${a.height}px; overflow: hidden; }
canvas { display: block; }
${a.css ?? ''}</style></head><body><div id="art">${a.html ?? ''}</div>
<script>${PAGE_HELPERS}
${a.script ?? ''}</script></body></html>`;
}

/** chromium.launch(), falling back to a headless shell of another Playwright version when the
 * bundled browser build is not installed (set PLAYWRIGHT_CHROMIUM_EXECUTABLE to force one) */
async function launch() {
  const forced = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (forced) return chromium.launch({ executablePath: forced });
  try {
    return await chromium.launch();
  } catch (e) {
    const dir = process.env.PLAYWRIGHT_BROWSERS_PATH;
    if (!dir || !existsSync(dir)) throw e;
    const shells = readdirSync(dir)
      .filter((d) => /^chromium_headless_shell-\d+$/.test(d))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
      .map((d) => join(dir, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell'))
      .filter((p) => existsSync(p));
    if (!shells.length) throw e;
    console.warn(`bundled Chromium missing; using ${shells[0]}`);
    return chromium.launch({ executablePath: shells[0] });
  }
}

const browser = await launch();
try {
  const context = await browser.newContext({ deviceScaleFactor: 1 });
  for (const a of selected) {
    const t0 = Date.now();
    // a fresh page per asset: page scripts declare top-level names (and window.draw)
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`${a.path}: page error: ${e.message}`));
    await page.setViewportSize({ width: a.width, height: a.height });
    await page.setContent(pageHtml(a), { waitUntil: 'load' });
    await page.evaluate(async () => {
      await Promise.all([...document.fonts].map((f) => f.load()));
      await document.fonts.ready;
      if (typeof window.draw === 'function') await window.draw();
    });
    const format = a.format ?? 'png';
    const buf = await page.screenshot({
      type: format,
      quality: format === 'jpeg' ? (a.quality ?? 85) : undefined,
      clip: { x: 0, y: 0, width: a.width, height: a.height },
      omitBackground: !!a.transparent,
    });
    // --out keeps the relative paths; otherwise public assets go to the site root
    const out = join(outRoot !== MEDIA ? outRoot : a.root === 'public' ? PUBLIC : MEDIA, a.path);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, buf);
    await page.close();
    console.log(`${a.path}  ${a.width}x${a.height}  ${(buf.length / 1024).toFixed(0)} KB  ${Date.now() - t0} ms`);
  }
} finally {
  await browser.close();
}
