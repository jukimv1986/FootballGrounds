// The two big menu illustrations, drawn procedurally on a canvas (seeded, so reproducible):
//  - megabackground01.jpg: a city at night with a floodlit stadium glowing over the river
//    (title screen, menu backgrounds, the career "city" tab)
//  - credits/bg.jpg: a striker in the spotlight on a floodlit pitch (title crossfade, credits,
//    "stadium" menu background; the CSS frames the player at ~78% / 64%)
import { BALL_PATTERN_JS } from './marks.mjs';

const SHARED_JS = `
/** tapered capsule (circle r1 at 1, circle r2 at 2, joined by the outer tangents) added to the current path */
function taper(ctx, x1, y1, r1, x2, y2, r2) {
  const dx = x2 - x1, dy = y2 - y1, d = Math.max(1e-6, Math.hypot(dx, dy));
  const a = Math.atan2(dy, dx), b = Math.acos(Math.max(-1, Math.min(1, (r1 - r2) / d)));
  ctx.moveTo(x1 + r1 * Math.cos(a + b), y1 + r1 * Math.sin(a + b));
  ctx.lineTo(x2 + r2 * Math.cos(a + b), y2 + r2 * Math.sin(a + b));
  ctx.arc(x2, y2, r2, a + b, a - b, true);
  ctx.lineTo(x1 + r1 * Math.cos(a - b), y1 + r1 * Math.sin(a - b));
  ctx.arc(x1, y1, r1, a - b, a + b, true);
  ctx.closePath();
}
/** fine monochrome grain so the big gradients do not band */
function grain(ctx, W, H, rng, alpha) {
  const n = makeCanvas(256, 256), nc = n.getContext('2d'), img = nc.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) { const v = rng(0, 255); img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  nc.putImageData(img, 0, 0);
  ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = ctx.createPattern(n, 'repeat'); ctx.fillRect(0, 0, W, H); ctx.restore();
}
function vignette(ctx, W, H, strength) {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + strength + ')');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}
`;

// ------------------------------------------------------------------ city at night

const city = {
  path: 'menu/backgrounds/megabackground01.jpg',
  width: 2560,
  height: 1440,
  format: 'jpeg',
  quality: 84,
  html: `<canvas id="c" width="2560" height="1440"></canvas>`,
  script: `${SHARED_JS}
async function draw() {
  const W = 2560, H = 1440;
  const ctx = document.getElementById('c').getContext('2d');
  const rng = makeRng(20261128);
  const waterY = Math.round(H * 0.8);
  const horizon = Math.round(H * 0.745);
  const SX = 1660; // stadium centre

  // ---- sky
  let g = ctx.createLinearGradient(0, 0, 0, waterY);
  g.addColorStop(0, '#020709'); g.addColorStop(0.35, '#04120e'); g.addColorStop(0.68, '#0b281e'); g.addColorStop(0.9, '#164133'); g.addColorStop(1, '#1c4b3a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, waterY);
  glow(ctx, SX, horizon - 80, 1250, 'rgba(110, 215, 165, 0.20)');
  glow(ctx, SX, horizon - 60, 760, 'rgba(255, 238, 205, 0.16)');
  glow(ctx, SX, horizon - 170, 470, 'rgba(225, 255, 238, 0.20)');
  glow(ctx, 520, horizon, 950, 'rgba(255, 168, 86, 0.10)');

  // ---- stars
  for (let i = 0; i < 750; i++) {
    const x = rng(0, W), y = Math.pow(rng(), 1.5) * H * 0.62;
    const lit = Math.max(0, 1 - Math.hypot(x - SX, y - horizon) / 900); // washed out near the stadium
    const a = rng(0.15, 0.75) * (1 - y / (H * 0.64)) * (1 - lit);
    const r = rng() < 0.03 ? rng(1.1, 1.7) : rng(0.4, 0.95);
    ctx.fillStyle = 'rgba(228, 246, 238,' + a + ')';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    if (r > 1.1) glow(ctx, x, y, 9, 'rgba(200, 240, 222,' + a * 0.6 + ')');
  }

  // ---- thin clouds lit from below by the stadium
  ctx.save(); ctx.filter = 'blur(38px)';
  for (let i = 0; i < 16; i++) {
    const x = rng(0, W), y = rng(H * 0.18, H * 0.56), rx = rng(220, 640), ry = rng(18, 54);
    const near = Math.max(0, 1 - Math.abs(x - SX) / 1300) * Math.max(0, 1 - Math.abs(y - horizon) / 900);
    ctx.fillStyle = 'rgba(' + (110 + 90 * near) + ',' + (180 + 60 * near) + ',' + (150 + 50 * near) + ',' + (0.035 + 0.12 * near) + ')';
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rng(-0.05, 0.05), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  const warm = (r) => r() < 0.12 ? 'rgba(205, 232, 255,' + r(0.35, 0.8) + ')' : 'rgba(255,' + Math.round(r(185, 225)) + ',' + Math.round(r(105, 160)) + ',' + r(0.3, 0.9) + ')';
  function windows(x, top, w, base, cw, ch, gx, gy, density) {
    const rows = []; // whole floors tend to be lit or dark together
    for (let wy = top + gy + 2; wy < base - ch - 4; wy += ch + gy) rows.push([wy, rng() < 0.75 ? density * 1.4 : density * 0.3]);
    for (const [wy, dens] of rows)
      for (let wx = x + gx; wx < x + w - cw - gx / 2; wx += cw + gx)
        if (rng() < dens) { ctx.fillStyle = warm(rng); ctx.fillRect(Math.round(wx), Math.round(wy), cw, ch); }
  }
  function redLight(x, y) { ctx.fillStyle = '#ff5a4a'; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill(); glow(ctx, x, y, 16, 'rgba(255, 80, 60, 0.55)'); }

  // ---- far skyline (hazy)
  {
    const base = horizon + 12;
    let x = -20;
    while (x < W) {
      const w = rng(34, 120);
      const downtown = Math.exp(-Math.pow((x - 780) / 430, 2));
      const east = Math.exp(-Math.pow((x - 2330) / 260, 2));
      const h = 50 + 330 * downtown + 170 * east + rng(0, 110);
      const gg = ctx.createLinearGradient(0, base - h, 0, base);
      gg.addColorStop(0, '#0b2219'); gg.addColorStop(1, '#173b2d');
      ctx.fillStyle = gg; ctx.fillRect(x, base - h, w, h);
      if (rng() < 0.25) { ctx.fillRect(x + w * 0.25, base - h - rng(10, 40), w * 0.5, 40); }
      if (h > 300 && rng() < 0.5) { const sp = rng(40, 110); ctx.fillRect(x + w / 2 - 1.5, base - h - sp, 3, sp); redLight(x + w / 2, base - h - sp); }
      windows(x, base - h, w, base, 2, 3, 4, 5, 0.22);
      x += w + rng(-6, 4);
    }
    // a slim broadcast tower in the east
    const tx = 2210, tb = base - 40;
    ctx.fillStyle = '#0d271d';
    ctx.beginPath(); ctx.moveTo(tx - 14, tb); ctx.lineTo(tx - 4, tb - 470); ctx.lineTo(tx + 4, tb - 470); ctx.lineTo(tx + 14, tb); ctx.fill();
    ctx.beginPath(); ctx.ellipse(tx, tb - 420, 34, 16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(tx - 22, tb - 440, 44, 14);
    ctx.fillRect(tx - 1.5, tb - 600, 3, 140); redLight(tx, tb - 600);
    for (let i = 0; i < 9; i++) { ctx.fillStyle = 'rgba(255, 214, 150, 0.8)'; ctx.fillRect(tx - 26 + i * 6, tb - 424, 3, 3); }
  }
  // haze over the far skyline
  g = ctx.createLinearGradient(0, horizon - 420, 0, horizon + 20);
  g.addColorStop(0, 'rgba(30, 80, 60, 0)'); g.addColorStop(1, 'rgba(40, 95, 72, 0.35)');
  ctx.fillStyle = g; ctx.fillRect(0, horizon - 420, W, 440);

  // ---- the stadium
  const rimY = horizon - 150, baseY = horizon + 30;
  const RX = 610, RY = 64, BRX = 650, BRY = 74;
  const light = []; // floodlight heads, drawn last
  function mast(x, top, foot, w, tilt) {
    ctx.fillStyle = '#081812';
    ctx.beginPath(); ctx.moveTo(x - w, foot); ctx.lineTo(x - w * 0.45, top + 40); ctx.lineTo(x + w * 0.45, top + 40); ctx.lineTo(x + w, foot); ctx.fill();
    // lattice hint
    ctx.strokeStyle = 'rgba(120, 200, 160, 0.10)'; ctx.lineWidth = 1;
    for (let y = top + 60; y < foot; y += 22) { ctx.beginPath(); ctx.moveTo(x - w * 0.6, y); ctx.lineTo(x + w * 0.6, y + 22); ctx.stroke(); }
    // the lamp bank
    ctx.save(); ctx.translate(x, top + 18); ctx.rotate(tilt);
    ctx.fillStyle = '#0a1a14'; ctx.fillRect(-46, -26, 92, 46);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) {
      ctx.fillStyle = '#fbfff9'; ctx.fillRect(-41 + c * 14.5, -21 + r * 13.5, 11, 10);
    }
    ctx.restore();
    light.push([x, top + 18]);
  }
  // back masts (behind the bowl)
  mast(SX - 330, rimY - 250, rimY + 10, 9, 0.12);
  mast(SX + 330, rimY - 250, rimY + 10, 9, -0.12);

  // light rising out of the bowl
  glow(ctx, SX, rimY - 10, 760, 'rgba(205, 255, 222, 0.30)');
  glow(ctx, SX, rimY, 420, 'rgba(240, 255, 245, 0.45)');

  // inside: the lit far stand and the pitch, seen over the near roof
  ctx.save();
  ctx.beginPath(); ctx.ellipse(SX, rimY, RX - 6, RY - 4, 0, 0, Math.PI * 2); ctx.clip();
  g = ctx.createLinearGradient(0, rimY - RY, 0, rimY + RY);
  g.addColorStop(0, '#163d2d'); g.addColorStop(0.3, '#3f9a6c'); g.addColorStop(0.55, '#79d6a2'); g.addColorStop(1, '#3d9a69');
  ctx.fillStyle = g; ctx.fillRect(SX - RX, rimY - RY, RX * 2, RY * 2);
  for (let i = 0; i < 4200; i++) { // the crowd in the far stand
    const a = rng(Math.PI * 1.02, Math.PI * 1.98), rr = rng(0.5, 0.97);
    const x = SX + Math.cos(a) * RX * rr, y = rimY + 10 + Math.sin(a) * RY * rr * 0.95;
    const c = rng();
    ctx.fillStyle = c < 0.4 ? 'rgba(235, 255, 245, 0.32)' : c < 0.85 ? 'rgba(8, 40, 24, 0.32)' : c < 0.93 ? 'rgba(242, 193, 78, 0.45)' : 'rgba(255, 120, 90, 0.35)';
    ctx.fillRect(x, y, 1.6, 1.6);
  }
  for (let k = 0; k < 9; k++) { // tiers
    ctx.strokeStyle = 'rgba(8, 36, 22,' + (0.32 - k * 0.025) + ')'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(SX, rimY + 10, RX * (0.97 - k * 0.055), RY * (0.92 - k * 0.08), 0, Math.PI, Math.PI * 2); ctx.stroke();
  }
  ctx.lineWidth = 16; ctx.strokeStyle = 'rgba(4, 18, 12, 0.55)'; // shadow under the far roof
  ctx.beginPath(); ctx.ellipse(SX, rimY, RX - 6, RY - 4, 0, Math.PI, Math.PI * 2); ctx.stroke();
  // the pitch with mowing stripes and lines
  const PX = SX, PY = rimY + 30, PRX = RX * 0.5, PRY = RY * 0.4;
  ctx.save(); ctx.beginPath(); ctx.ellipse(PX, PY, PRX, PRY, 0, 0, Math.PI * 2); ctx.clip();
  for (let k = -10; k < 10; k++) { ctx.fillStyle = k % 2 ? '#3fcf7c' : '#59e092'; ctx.fillRect(PX + k * PRX * 0.1, PY - PRY, PRX * 0.1 + 1, PRY * 2); }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(PX, PY, PRX * 0.86, PRY * 0.72, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(PX, PY - PRY * 0.72); ctx.lineTo(PX, PY + PRY * 0.72); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(PX, PY, PRX * 0.12, PRY * 0.22, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  // the facade: from the near half of the roof rim down to the base
  ctx.beginPath();
  ctx.ellipse(SX, rimY, RX, RY, 0, 0, Math.PI, false);
  ctx.ellipse(SX, baseY, BRX, BRY, 0, Math.PI, 0, true);
  ctx.closePath();
  g = ctx.createLinearGradient(0, rimY, 0, baseY + BRY);
  g.addColorStop(0, '#0f271e'); g.addColorStop(0.5, '#0a1c15'); g.addColorStop(1, '#06120d');
  ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.clip();
  // vertical facade fins, lit green near the middle
  for (let i = 1; i < 72; i++) {
    const t = Math.PI * (i / 72);
    const x1 = SX + Math.cos(t) * RX, y1 = rimY + Math.sin(t) * RY + 26;
    const x2 = SX + Math.cos(t) * BRX, y2 = baseY + Math.sin(t) * BRY;
    const face = Math.sin(t);
    ctx.strokeStyle = 'rgba(61, 220, 132,' + (0.06 + 0.22 * face * face) + ')';
    ctx.lineWidth = 2 + 2 * face;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  // glowing concourse band and the gates
  for (const [f, col, wdt] of [[0.42, 'rgba(255, 214, 140, 0.85)', 7], [0.7, 'rgba(255, 214, 140, 0.35)', 3]]) {
    ctx.strokeStyle = col; ctx.lineWidth = wdt;
    ctx.beginPath(); ctx.ellipse(SX, rimY + (baseY - rimY) * f, RX + (BRX - RX) * f, RY + (BRY - RY) * f, 0, 0.05, Math.PI - 0.05); ctx.stroke();
  }
  ctx.restore();
  // the roof lip catching the light
  ctx.lineWidth = 9; ctx.strokeStyle = '#0c241b';
  ctx.beginPath(); ctx.ellipse(SX, rimY, RX, RY, 0, 0, Math.PI); ctx.stroke();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(225, 255, 238, 0.9)';
  ctx.beginPath(); ctx.ellipse(SX, rimY - 3, RX - 4, RY - 4, 0, 0.02, Math.PI - 0.02); ctx.stroke();
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(190, 255, 215, 0.55)';
  ctx.beginPath(); ctx.ellipse(SX, rimY, RX - 2, RY - 2, 0, Math.PI, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 9; i++) { // gates
    const t = Math.PI * (0.18 + 0.64 * (i / 8));
    const x = SX + Math.cos(t) * BRX * 0.985, y = baseY + Math.sin(t) * BRY - 22;
    ctx.fillStyle = 'rgba(255, 226, 170, 0.9)'; ctx.fillRect(x - 9, y, 18, 18);
    glow(ctx, x, y + 10, 40, 'rgba(255, 210, 140, 0.35)');
  }
  // front masts
  mast(SX - 690, rimY - 330, baseY + 30, 12, 0.22);
  mast(SX + 690, rimY - 330, baseY + 30, 12, -0.22);

  // ---- nearer skyline on both sides
  function block(x0, x1, base, hMin, hMax, color) {
    let x = x0;
    while (x < x1) {
      const w = rng(70, 170), h = rng(hMin, hMax);
      ctx.fillStyle = color; ctx.fillRect(x, base - h, w, h + 4);
      if (rng() < 0.3) ctx.fillRect(x + w * 0.15, base - h - 18, w * 0.7, 20);
      if (rng() < 0.18) { ctx.fillStyle = 'rgba(255, 210, 140, 0.55)'; ctx.fillRect(x + 4, base - h + 6, w - 8, 3); }
      windows(x, base - h, w, base, 4, 6, 5, 6, 0.32);
      x += w + rng(4, 18);
    }
  }
  block(-30, SX - 790, waterY - 4, 120, 420, '#071510');
  block(-10, 900, waterY - 4, 60, 220, '#050f0b');
  block(SX + 780, W + 40, waterY - 4, 90, 300, '#06130e');

  // ---- floodlights on top of everything
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const [x, y] of light) {
    glow(ctx, x, y, 260, 'rgba(200, 255, 225, 0.30)');
    glow(ctx, x, y, 90, 'rgba(255, 255, 250, 0.75)');
    ctx.fillStyle = 'rgba(235, 255, 245, 0.30)';
    ctx.beginPath(); ctx.ellipse(x, y, 260, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    // beams down into the bowl
    ctx.filter = 'blur(14px)';
    g = ctx.createLinearGradient(x, y, SX, rimY);
    g.addColorStop(0, 'rgba(220, 255, 235, 0.22)'); g.addColorStop(1, 'rgba(220, 255, 235, 0.02)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(SX + (x - SX) * 0.15 - 120, rimY + 10); ctx.lineTo(SX + (x - SX) * 0.15 + 120, rimY + 10); ctx.closePath(); ctx.fill();
    ctx.filter = 'none';
  }
  ctx.restore();

  // ---- embankment with street lamps
  ctx.fillStyle = '#030a07'; ctx.fillRect(0, waterY - 8, W, 12);
  const lamps = [];
  for (let x = 30; x < W; x += 116) {
    ctx.fillStyle = '#030a07'; ctx.fillRect(x - 1, waterY - 38, 2, 32);
    lamps.push([x, waterY - 40]);
  }

  // ---- river with rippled reflections
  const reflH = waterY - Math.round(H * 0.35);
  const src = makeCanvas(W, reflH), sc = src.getContext('2d');
  sc.translate(0, reflH); sc.scale(1, -1);
  sc.drawImage(ctx.canvas, 0, waterY - reflH, W, reflH, 0, 0, W, reflH);
  // seen from the water you look at the facade, not into the bowl
  sc.setTransform(1, 0, 0, 1, 0, 0);
  sc.fillStyle = '#0c2219'; sc.beginPath(); sc.ellipse(SX, waterY - rimY, RX + 4, RY + 6, 0, 0, Math.PI * 2); sc.fill();
  sc.strokeStyle = 'rgba(225, 255, 238, 0.7)'; sc.lineWidth = 3; sc.beginPath(); sc.ellipse(SX, waterY - rimY + 3, RX - 4, RY - 4, 0, Math.PI, Math.PI * 2); sc.stroke();
  const rip = makeCanvas(W, H - waterY), rc = rip.getContext('2d');
  for (let y = 0; y < H - waterY; y++) {
    const depth = y / (H - waterY);
    const sy = Math.min(reflH - 1, Math.floor(y * 1.15));
    const dx = Math.sin(y * 0.5 + rng(0, 0.8)) * (3 + 26 * depth) + rng(-1, 1) * 5 * depth;
    rc.drawImage(src, 0, sy, W, 1, dx, y, W, 1);
  }
  ctx.fillStyle = '#020806'; ctx.fillRect(0, waterY + 4, W, H - waterY);
  ctx.save(); ctx.globalAlpha = 0.5; ctx.filter = 'blur(3px)'; ctx.drawImage(rip, 0, waterY + 4); ctx.restore();
  g = ctx.createLinearGradient(0, waterY, 0, H);
  g.addColorStop(0, 'rgba(2, 8, 6, 0.15)'); g.addColorStop(1, 'rgba(2, 8, 6, 0.92)');
  ctx.fillStyle = g; ctx.fillRect(0, waterY + 4, W, H - waterY);
  // shimmer under the bright lights
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const [x, y] of [...light, [SX, rimY]]) {
    for (let i = 0; i < 70; i++) {
      const yy = waterY + 10 + Math.pow(rng(), 1.3) * (H - waterY - 20);
      const w = rng(20, 90) * (1 + (yy - waterY) / 200);
      ctx.fillStyle = 'rgba(200, 255, 225,' + rng(0.04, 0.16) * (1 - (yy - waterY) / (H - waterY)) + ')';
      ctx.fillRect(x - w / 2 + rng(-30, 30), yy, w, rng(1, 3));
    }
  }
  for (const [x, y] of lamps) {
    glow(ctx, x, y, 26, 'rgba(255, 200, 120, 0.55)');
    ctx.fillStyle = 'rgba(255, 236, 200, 0.95)'; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 10; i++) {
      const yy = waterY + 8 + i * rng(6, 14);
      ctx.fillStyle = 'rgba(255, 190, 110,' + 0.18 * (1 - i / 10) + ')';
      ctx.fillRect(x - rng(4, 12), yy, rng(8, 24), 2);
    }
  }
  ctx.restore();

  vignette(ctx, W, H, 0.55);
  grain(ctx, W, H, rng, 0.05);
}`,
};

// ------------------------------------------------------------------ striker in the spotlight

const striker = {
  path: 'menu/credits/bg.jpg',
  width: 1280,
  height: 1024,
  format: 'jpeg',
  quality: 84,
  html: `<canvas id="c" width="1280" height="1024"></canvas>`,
  script: `${SHARED_JS}${BALL_PATTERN_JS}
async function draw() {
  const W = 1280, H = 1024;
  const ctx = document.getElementById('c').getContext('2d');
  const rng = makeRng(1872);
  const horizonY = Math.round(H * 0.6);
  // every CSS crop of this image (cover at 78%/64%, Ken Burns zoom) keeps roughly x 150-1150, y 260-840
  const feetX = 965, feetY = 800, S = 1.72; // player units are cm, feet at the origin, y up
  const P = (x, y) => [feetX + x * S, feetY - y * S];

  // ---- night and the stands
  ctx.fillStyle = '#020605'; ctx.fillRect(0, 0, W, H);
  let g = ctx.createLinearGradient(0, H * 0.12, 0, horizonY);
  g.addColorStop(0, 'rgba(14, 36, 26, 0)'); g.addColorStop(1, 'rgba(16, 44, 31, 0.9)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, horizonY);
  // roof edge + tiers
  ctx.fillStyle = '#010403';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H * 0.13); ctx.quadraticCurveTo(W * 0.5, H * 0.2, 0, H * 0.16); ctx.fill();
  for (let k = 0; k < 14; k++) {
    const y = H * 0.22 + k * k * 1.6 + k * 12;
    ctx.fillStyle = 'rgba(120, 190, 150,' + (0.025 + k * 0.003) + ')'; ctx.fillRect(0, y, W, 2);
  }
  // the crowd: rows of people (tiny dabs) in the tiers, lit more towards the floodlight, out of focus
  {
    const crowd = makeCanvas(W, H), cc = crowd.getContext('2d');
    const top = H * 0.2;
    for (let row = 0; row < 120; row++) {
      const t = row / 119, y = top + Math.pow(t, 1.25) * (horizonY - 26 - top);
      const sz = 1.2 + t * 3.4;
      for (let x = rng(0, sz); x < W; x += sz * rng(0.9, 1.6)) {
        const lit = 0.35 + 0.65 * Math.max(0, 1 - Math.hypot(x - 1150, y - 120) / 1100);
        const c = rng();
        const col = c < 0.45 ? [150, 175, 160] : c < 0.75 ? [25, 60, 40] : c < 0.86 ? [200, 160, 70] : c < 0.94 ? [70, 150, 100] : [190, 80, 60];
        cc.fillStyle = 'rgba(' + col.map((v) => Math.round(v * lit)).join(',') + ',' + (0.18 + 0.22 * t) + ')';
        cc.fillRect(x, y + rng(-sz, sz) * 0.4, sz * 0.8, sz * 1.1);
      }
      if (row % 9 === 0) { cc.fillStyle = 'rgba(0, 0, 0, 0.5)'; cc.fillRect(0, y - sz, W, sz * 0.9); } // tier walls
    }
    // a scatter of phone lights and camera flashes
    cc.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 110; i++) {
      const y = top + rng() * (horizonY - top - 40), x = rng(0, W);
      const c = rng() < 0.75 ? '255, 250, 235' : '255, 210, 130';
      glow(cc, x, y, rng(2.5, 6.5), 'rgba(' + c + ',' + rng(0.25, 0.6) + ')');
    }
    ctx.save(); ctx.filter = 'blur(3.4px)'; ctx.drawImage(crowd, 0, 0); ctx.restore();
  }
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  glow(ctx, 1150, 160, 700, 'rgba(120, 210, 160, 0.10)');
  ctx.restore();

  // LED boards along the touchline, out of focus
  ctx.save(); ctx.filter = 'blur(5px)';
  let bx = -40;
  const boardCols = ['#3ddc84', '#f2c14e', '#eef4ef', '#ff8a1c', '#5db2ff', '#3ddc84'];
  while (bx < W) { const w = rng(160, 300); ctx.fillStyle = boardCols[Math.floor(rng(0, boardCols.length))]; ctx.globalAlpha = rng(0.28, 0.45); ctx.fillRect(bx, horizonY - 16, w - 14, 16); bx += w; }
  ctx.restore();

  // ---- the pitch: mowing stripes in perspective
  for (let z = 4, k = 0; z < 140; z += 3.2, k++) {
    const y0 = horizonY + 2400 / (z + 3.2), y1 = horizonY + 2400 / z;
    ctx.fillStyle = k % 2 ? '#07200f' : '#0a2a15';
    ctx.fillRect(0, y0, W, y1 - y0 + 1);
  }
  g = ctx.createLinearGradient(0, horizonY, 0, horizonY + 120);
  g.addColorStop(0, 'rgba(2, 8, 5, 0.85)'); g.addColorStop(1, 'rgba(2, 8, 5, 0)');
  ctx.fillStyle = g; ctx.fillRect(0, horizonY, W, 120);
  // pool of light around the striker
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  ctx.translate(feetX - 25, feetY + 5); ctx.scale(1, 0.24);
  g = ctx.createRadialGradient(0, 0, 0, 0, 0, 360);
  g.addColorStop(0, 'rgba(120, 230, 150, 0.55)'); g.addColorStop(0.5, 'rgba(70, 170, 100, 0.22)'); g.addColorStop(1, 'rgba(40, 120, 70, 0)');
  ctx.fillStyle = g; ctx.fillRect(-360, -360, 720, 720);
  ctx.restore();
  // grass texture in the light
  for (let i = 0; i < 5000; i++) {
    const x = feetX - 25 + rng.gauss() * 180, y = feetY + 5 + rng.gauss() * 40;
    if (y < horizonY + 40) continue;
    const l = rng(3, 9) * (0.6 + (y - horizonY) / 500);
    ctx.strokeStyle = rng() < 0.55 ? 'rgba(150, 240, 165,' + rng(0.05, 0.16) + ')' : 'rgba(0, 0, 0,' + rng(0.08, 0.2) + ')';
    ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rng(-1.5, 1.5), y - l); ctx.stroke();
  }
  // a chalk line crossing the pitch in front of him
  {
    const ax = 200, ay = H, bx2 = W, by = 846;
    g = ctx.createLinearGradient(ax, ay, bx2, by);
    g.addColorStop(0, 'rgba(235, 245, 238, 0.10)'); g.addColorStop(0.62, 'rgba(235, 245, 238, 0.30)'); g.addColorStop(0.78, 'rgba(240, 255, 245, 0.62)'); g.addColorStop(0.95, 'rgba(235, 245, 238, 0.25)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(ax - 6, ay); ctx.lineTo(bx2, by - 2.5); ctx.lineTo(bx2, by + 2.5); ctx.lineTo(ax + 6, ay); ctx.fill();
  }

  // ---- the spotlight cone
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.filter = 'blur(22px)';
  g = ctx.createLinearGradient(0, -100, 0, feetY + 40);
  g.addColorStop(0, 'rgba(220, 255, 235, 0.02)'); g.addColorStop(0.35, 'rgba(220, 255, 235, 0.07)'); g.addColorStop(0.9, 'rgba(210, 255, 225, 0.13)'); g.addColorStop(1, 'rgba(210, 255, 225, 0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(1020, -120); ctx.lineTo(1085, -120); ctx.lineTo(1170, feetY + 34); ctx.lineTo(770, feetY + 34); ctx.closePath(); ctx.fill();
  ctx.restore();

  // ---- shadows
  ctx.save(); ctx.filter = 'blur(7px)';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.beginPath(); ctx.ellipse(feetX - 22, feetY + 5, 100, 11, -0.02, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(feetX - 60, feetY + 7, 23, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // ---- the striker (side-on, facing left, right leg drawn back to strike)
  const J = {
    head: [-18, 167], neckTop: [-14, 158], neckBase: [-9, 149],
    shL: [-16, 144], elL: [-41, 136], haL: [-63, 139],
    shR: [6, 146], elR: [21, 126], haR: [34, 107],
    pelvis: [2, 98], hipL: [-1, 95], knL: [-9, 52], anL: [-5, 9], heelL: [3, 3], toeL: [-21, 2],
    hipR: [5, 97], knR: [27, 62], anR: [60, 86], toeR: [77, 90],
  };
  const body = makeCanvas(W, H), bc = body.getContext('2d');
  const colors = { shirt: '#0a2619', shirtFar: '#071d13', skin: '#150e0a', skinFar: '#0f0a07', shorts: '#040605', sock: '#0a2619', sockFar: '#071d13', boot: '#050606', hair: '#050403' };
  function part(col, segs) { // segs: [[ja, ra, jb, rb], ...] in cm
    bc.fillStyle = col; bc.beginPath();
    for (const [a, ra, b, rb] of segs) { const pa = P(...a), pb = P(...b); taper(bc, pa[0], pa[1], ra * S, pb[0], pb[1], rb * S); }
    bc.fill();
  }
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  function leg(hip, kn, an, toe, heel, far) {
    const sk = far ? colors.skinFar : colors.skin, so = far ? colors.sockFar : colors.sock;
    part(sk, [[hip, 9.4, lerp(hip, kn, 0.45), 8.3], [lerp(hip, kn, 0.45), 8.3, kn, 6.0]]);
    const calf = lerp(kn, an, 0.3);
    part(so, [[kn, 5.8, calf, 6.5], [calf, 6.5, an, 3.9]]);
    part(colors.boot, heel ? [[heel, 4.2, toe, 3.1], [an, 4.4, heel, 4.2]] : [[an, 4.5, toe, 3.1]]);
    // a hint of a lighter sole and the sock turn-over below the knee
    part(far ? '#16201b' : '#1c2a23', heel ? [[lerp(heel, toe, 0.05), 1.2, lerp(heel, toe, 0.95), 1.0]] : [[lerp(an, toe, 0.25), 1.1, toe, 0.9]]);
    part(far ? '#0d2a1c' : '#103424', [[lerp(kn, an, 0.1), 6.2, lerp(kn, an, 0.17), 6.4]]);
    part(colors.shorts, [[hip, 11.2, lerp(hip, kn, 0.45), 10]]);
  }
  function arm(sh, el, ha, far) {
    const sk = far ? colors.skinFar : colors.skin;
    const fore = lerp(el, ha, 0.3);
    part(sk, [[sh, 6.2, lerp(sh, el, 0.45), 5.6], [lerp(sh, el, 0.45), 5.6, el, 4.5], [el, 4.5, fore, 4.6], [fore, 4.6, lerp(el, ha, 0.85), 3.3]]);
    // hand: a loose fist along the forearm
    const a = P(...lerp(el, ha, 0.8)), b = P(...ha);
    bc.save(); bc.fillStyle = sk; bc.translate(b[0], b[1]); bc.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
    bc.beginPath(); bc.ellipse(0, 0, 5.4 * S, 3.9 * S, 0, 0, Math.PI * 2); bc.fill(); bc.restore();
    part(far ? colors.shirtFar : colors.shirt, [[sh, 8.2, lerp(sh, el, 0.52), 7.0]]);
    part(far ? '#0d2a1c' : '#123a28', [[lerp(sh, el, 0.47), 7.1, lerp(sh, el, 0.54), 7.1]]); // sleeve hem
  }
  // far side first
  arm(J.shR, J.elR, J.haR, true);
  leg(J.hipR, J.knR, J.anR, J.toeR, null, true);
  // torso and neck
  part(colors.shorts, [[J.pelvis, 14, [1, 108], 14]]);
  part(colors.skin, [[J.neckBase, 6.6, J.neckTop, 5.8]]);
  part(colors.shirt, [[[1, 106], 15, [-6, 136], 17.4], [J.shL, 8.6, J.shR, 8.6], [[-3, 112], 14, [-11, 145], 10]]);
  // head in profile, looking down at the ball
  {
    const [hx, hy] = P(...J.head);
    bc.save(); bc.translate(hx, hy); bc.rotate(-0.42); bc.scale(S, -S); // head-local cm, y up, facing -x
    bc.fillStyle = colors.skin; bc.beginPath();
    bc.moveTo(0, 12); bc.bezierCurveTo(7, 12, 11, 7, 10.5, 0); bc.bezierCurveTo(10.2, -5, 6, -9, 1, -10.5);
    bc.bezierCurveTo(-3, -11.5, -6.5, -11.5, -8.6, -10); bc.lineTo(-9.6, -7.2); bc.lineTo(-10.4, -4.4); bc.lineTo(-10.2, -3.4);
    bc.lineTo(-12.6, -0.8); bc.lineTo(-10.6, 2.6); bc.bezierCurveTo(-10.8, 7, -7, 12, 0, 12); bc.fill();
    bc.fillStyle = colors.hair; bc.beginPath();
    bc.moveTo(-10.4, 5.2); bc.bezierCurveTo(-10, 12.4, -2, 14.6, 4, 13.4); bc.bezierCurveTo(10, 12.2, 12.4, 6, 11.4, -1); bc.bezierCurveTo(10.6, -4.6, 8.6, -6.6, 6.6, -6.4);
    bc.bezierCurveTo(6.4, -2, 2, 6, -10.4, 5.2); bc.fill();
    bc.restore();
  }
  // near side
  leg(J.hipL, J.knL, J.anL, J.toeL, J.heelL, false);
  arm(J.shL, J.elL, J.haL, false);
  // shirt number hint on the back
  {
    const [x, y] = P(5, 128);
    bc.save(); bc.translate(x, y); bc.rotate(0.16);
    bc.fillStyle = 'rgba(242, 193, 78, 0.09)'; bc.font = '900 ' + (21 * S) + 'px "FC Caps"'; bc.textAlign = 'center'; bc.fillText('9', 0, 0);
    bc.restore();
  }
  // light the figure: top-down gradient, then rim light from the spotlight (up and behind) and green bounce from the grass
  bc.save(); bc.globalCompositeOperation = 'source-atop';
  g = bc.createLinearGradient(0, feetY - 190 * S, 0, feetY);
  g.addColorStop(0, 'rgba(0, 0, 0, 0)'); g.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
  bc.fillStyle = g; bc.fillRect(0, 0, W, H);
  bc.restore();
  function rim(dx, dy, color, blur, alpha) {
    const r = makeCanvas(W, H), rc = r.getContext('2d');
    rc.drawImage(body, 0, 0);
    rc.globalCompositeOperation = 'source-in'; rc.fillStyle = color; rc.fillRect(0, 0, W, H);
    rc.globalCompositeOperation = 'destination-out'; rc.drawImage(body, -dx, -dy);
    bc.save(); bc.globalCompositeOperation = 'source-atop'; bc.globalAlpha = alpha; bc.filter = 'blur(' + blur + 'px)'; bc.drawImage(r, 0, 0); bc.restore();
  }
  rim(4.5, -6, 'rgb(150, 225, 185)', 3, 0.35);
  rim(2.2, -3.2, 'rgb(236, 255, 244)', 0.8, 1.0);
  rim(-2.4, 3, 'rgb(60, 160, 95)', 1.4, 0.4);
  ctx.drawImage(body, 0, 0);

  // ---- the ball (same design as the menu ball), lit from above
  {
    const [cx, cy] = P(-33, 11), R = 11 * S, SS = 3;
    const x0 = Math.floor(cx - R - 1), y0 = Math.floor(cy - R - 1), n = Math.ceil(2 * R + 2);
    const img = ctx.getImageData(x0, y0, n, n);
    const L = [0.45, 0.72, 0.52]; const ll = Math.hypot(...L); L.forEach((c, i) => (L[i] = c / ll));
    const rot = (x, y, z) => { const a = 0.9, b = 0.5; [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]; [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)]; return [x, y, z]; };
    for (let py = 0; py < n; py++) for (let px = 0; px < n; px++) {
      let r = 0, gg = 0, b = 0, cov = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = (x0 + px + (sx + 0.5) / SS - cx) / R, y = -(y0 + py + (sy + 0.5) / SS - cy) / R;
        if (x * x + y * y > 1) continue;
        const z = Math.sqrt(1 - x * x - y * y);
        const al = ballAlbedo(...rot(x, y, z));
        const diff = Math.max(0, x * L[0] + y * L[1] + z * L[2]);
        const sh = 0.12 + 0.95 * Math.pow(diff, 1.3);
        const bounce = Math.max(0, -y) * 0.25;
        r += al[0] * sh + 40 * bounce; gg += al[1] * sh + 110 * bounce; b += al[2] * sh + 60 * bounce; cov++;
      }
      if (!cov) continue;
      const i = (py * n + px) * 4, t = cov / (SS * SS);
      img.data[i] = img.data[i] * (1 - t) + Math.min(255, r / cov) * t;
      img.data[i + 1] = img.data[i + 1] * (1 - t) + Math.min(255, gg / cov) * t;
      img.data[i + 2] = img.data[i + 2] * (1 - t) + Math.min(255, b / cov) * t;
    }
    ctx.putImageData(img, x0, y0);
  }

  // ---- floodlight glare top right, dust in the beam
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  glow(ctx, 1210, 30, 460, 'rgba(190, 255, 220, 0.22)');
  glow(ctx, 1210, 30, 120, 'rgba(255, 255, 250, 0.8)');
  ctx.filter = 'blur(2px)';
  ctx.fillStyle = 'rgba(230, 255, 240, 0.35)'; ctx.beginPath(); ctx.ellipse(1210, 30, 520, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.filter = 'blur(6px)';
  for (let i = 0; i < 12; i++) {
    const a = Math.PI * (0.55 + 0.4 * (i / 11)) + rng(-0.03, 0.03), len = rng(380, 900);
    g = ctx.createLinearGradient(1210, 30, 1210 + Math.cos(a) * len, 30 + Math.sin(a) * len);
    g.addColorStop(0, 'rgba(220, 255, 235, 0.10)'); g.addColorStop(1, 'rgba(220, 255, 235, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(1210, 30); ctx.lineTo(1210 + Math.cos(a - 0.012) * len, 30 + Math.sin(a - 0.012) * len); ctx.lineTo(1210 + Math.cos(a + 0.012) * len, 30 + Math.sin(a + 0.012) * len); ctx.fill();
  }
  ctx.filter = 'none';
  for (let i = 0; i < 220; i++) {
    const t = rng(), y = -100 + t * (feetY - 60), half = 35 + t * 200, x = 1052 + (962 - 1052) * t + rng(-half, half);
    const r = rng(0.5, 1.7);
    ctx.fillStyle = 'rgba(225, 255, 238,' + rng(0.08, 0.4) + ')';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();

  vignette(ctx, W, H, 0.7);
}`,
};

export const scenes = [city, striker];
