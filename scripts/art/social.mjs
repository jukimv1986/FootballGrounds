// Link preview art: public/og-image.jpg, the 1200x630 picture that Open Graph / Twitter cards show
// when someone shares the game's address (index.html points og:image and twitter:image at it). A
// JPEG: some apps (WhatsApp) skip preview images much over 300 KB.
// The striker-in-the-spotlight scene (scenes.mjs) is painted again into a hidden canvas and cropped,
// with the wordmark, the pitch line and the "can you beat my career?" hook over it.
import { C, mandarinIcon } from './common.mjs';
import { scenes } from './scenes.mjs';

const striker = scenes.find((a) => a.path === 'menu/credits/bg.png');

const og = {
  path: 'og-image.jpg',
  root: 'public',
  width: 1200,
  height: 630,
  format: 'jpeg',
  quality: 86,
  css: `
    #scene { position: absolute; left: 0; top: 0; }
    #c { display: none; }
    .copy { position: absolute; left: 76px; top: 70px; width: 640px; font-family: 'FC Caps'; color: ${C.text}; }
    .wm { display: grid; line-height: 0.82; text-transform: uppercase; }
    .wm .top { font-weight: 800; font-size: 34px; letter-spacing: 0.6em; color: ${C.accent}; padding-left: 0.1em; }
    .wm .main { font-weight: 900; font-size: 168px; letter-spacing: 0.01em; background: linear-gradient(180deg, #ffffff 35%, #b5d8c3 100%); -webkit-background-clip: text; background-clip: text; color: transparent; filter: drop-shadow(0 10px 30px rgba(0, 0, 0, 0.6)); }
    .wm .bar { display: block; height: 8px; width: 300px; margin-top: 18px; border-radius: 2px; background: linear-gradient(90deg, ${C.accent}, rgba(61, 220, 132, 0)); transform: skewX(-20deg); transform-origin: left; }
    .tag { margin: 34px 0 0; font-family: 'FC Sans'; font-weight: 800; font-size: 40px; line-height: 1.12; color: #f4f8f5; text-shadow: 0 2px 16px rgba(0, 0, 0, 0.7); }
    .sub { margin: 12px 0 0; font-family: 'FC Sans'; font-weight: 800; font-size: 27px; line-height: 1.3; color: ${C.textDim}; text-shadow: 0 2px 12px rgba(0, 0, 0, 0.7); }
    .hook { position: absolute; left: 76px; bottom: 58px; display: flex; align-items: center; gap: 14px; height: 64px; padding: 0 28px 0 18px; border-radius: 32px;
      border: 2px solid rgba(242, 193, 78, 0.65); background: linear-gradient(90deg, rgba(242, 193, 78, 0.24), rgba(242, 193, 78, 0.08)); font-family: 'FC Caps'; font-weight: 900; font-size: 30px; letter-spacing: 0.04em; color: #ffe08a; }
    .studio { position: absolute; right: 40px; top: 30px; display: flex; align-items: center; gap: 10px; font-family: 'FC Caps'; font-weight: 800; font-size: 21px; letter-spacing: 0.12em; color: rgba(255, 244, 230, 0.78); text-transform: uppercase; }
  `,
  html: `<canvas id="c" width="1280" height="1024"></canvas><canvas id="scene" width="1200" height="630"></canvas>
    <div class="copy">
      <div class="wm"><span class="top">Football</span><span class="main">Career</span><span class="bar"></span></div>
      <p class="tag">From academy kid to legend.</p>
      <p class="sub">Play a whole footballer's life in your browser:<br>matches, training, transfers, trophies. Free.</p>
    </div>
    <div class="hook"><svg width="34" height="34" viewBox="0 0 64 64" aria-hidden="true"><path fill="#f2c14e" d="M14 4h36v10c0 16-8 24-18 26-10-2-18-10-18-26zM28 39h8v11h-8zM19 50h26v6H19zM15 56h34v6H15z"/><path fill="none" stroke="#f2c14e" stroke-width="4.5" stroke-linecap="round" d="M14 9C2 9 2 26 17 28M50 9c12 0 12 17-3 19"/></svg>Can you beat my career?</div>
    <div class="studio"><svg width="30" height="34" viewBox="-34 -40 68 76">${mandarinIcon(28, { id: 'ogm' })}</svg>Mandarina Games</div>`,
  // the striker scene's own draw(), renamed, paints the hidden 1280x1024 canvas #c
  script: `${striker.script.replace('async function draw()', 'async function drawStriker()')}
async function draw() {
  await drawStriker();
  const src = document.getElementById('c');
  const ctx = document.getElementById('scene').getContext('2d');
  // crop: the floodlight's rays and the player (feet at 965, 800) to the right, grass under the copy
  ctx.drawImage(src, 0, 190, 1280, 672, 0, 0, 1200, 630);
  // a shade on the left for the copy, and a soft frame
  let g = ctx.createLinearGradient(0, 0, 820, 0);
  g.addColorStop(0, 'rgba(2, 8, 5, 0.92)'); g.addColorStop(0.55, 'rgba(2, 8, 5, 0.62)'); g.addColorStop(1, 'rgba(2, 8, 5, 0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1200, 630);
  g = ctx.createLinearGradient(0, 430, 0, 630);
  g.addColorStop(0, 'rgba(2, 8, 5, 0)'); g.addColorStop(1, 'rgba(2, 8, 5, 0.55)');
  ctx.fillStyle = g; ctx.fillRect(0, 430, 1200, 200);
}`,
};

export const social = [og];
