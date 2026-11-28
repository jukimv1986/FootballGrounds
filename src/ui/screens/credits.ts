// Credits: the scrolling credits roll over the "striker in the spotlight" background with
// bouncing balls. The open-source projects the game builds on are acknowledged on the separate
// licenses screen (./licenses.ts), reachable from here.
//
// ↑/↓ (or the wheel / a drag) scroll faster or back.

import { dataUrl, h } from '../dom';
import { withNav } from '../nav';
import { back, pushScreen, type Screen } from '../router';
import { HINT_BACK, hintBar, prefersReducedMotion } from '../widgets';
import { createLicensesScreen } from './licenses';

type CreditKind = 'header' | 'sub' | 'credit' | 'space';
interface CreditLine {
  kind: CreditKind;
  text: string;
}

function buildCredits(): CreditLine[] {
  const credits: CreditLine[] = [];
  const AddWhitespace = (n = 1) => {
    for (let i = 0; i < n; i++) credits.push({ kind: 'space', text: '' });
  };
  const AddHeader = (text: string) => {
    AddWhitespace(3);
    credits.push({ kind: 'header', text });
    AddWhitespace();
  };
  const AddSubHeader = (text: string) => {
    AddWhitespace();
    credits.push({ kind: 'sub', text });
  };
  const AddCredit = (text: string) => credits.push({ kind: 'credit', text });

  AddCredit('Mandarina Games presents');
  AddHeader('FOOTBALL CAREER');
  AddCredit('live the life of a professional footballer');
  AddWhitespace(2);

  AddSubHeader('a game by');
  AddCredit('Mandarina Games');

  AddHeader('the game');

  AddSubHeader('game design & direction');
  AddCredit('Mandarina Games');

  AddSubHeader('career mode: life on and off the pitch');
  AddCredit('Mandarina Games');

  AddSubHeader('match engine, AI & animation');
  AddCredit('Mandarina Games');
  AddCredit('evolved from an open-source football engine');
  AddCredit('(see Open-source licenses)');

  AddSubHeader('menus, broadcast graphics & art');
  AddCredit('Mandarina Games');

  AddSubHeader('clubs, leagues & players');
  AddCredit('all clubs, leagues, sponsors and players in this game');
  AddCredit('are fictional. any resemblance is coincidental.');

  AddHeader('built with');

  AddSubHeader('rendering');
  AddCredit('three.js');

  AddSubHeader('language & tooling');
  AddCredit('TypeScript, Vite, Vitest, Playwright');

  AddSubHeader('typeface');
  AddCredit("Alegreya Sans by Juan Pablo del Peral");

  AddHeader('thank you');

  AddSubHeader('to the open-source community');
  AddCredit('whose work made this game possible');

  AddSubHeader('to every player who ever dreamt of the big stage');
  AddCredit('this one is for you');

  AddWhitespace(4);
  AddHeader('FULL TIME');
  AddWhitespace(2);
  AddCredit('© 2026 Mandarina Games');
  AddWhitespace(16);
  return credits;
}

const NUM_BALLS = 12;

function random(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function createCreditsScreen(): Screen {
  const lines = buildCredits();
  const column = h(
    'div',
    { class: 'credits-column' },
    lines.map((l) => (l.kind === 'space' ? h('div', { class: 'credit credit--space', 'aria-hidden': 'true' }) : h('div', { class: `credit credit--${l.kind}` }, l.text))),
  );
  const viewport = h('div', { class: 'credits-viewport' }, column);
  const ballLayer = h('div', { class: 'credits-balls', 'aria-hidden': 'true' });
  const ballImg = dataUrl('media/menu/credits/ball.png');

  // C++: ballPos = (random(60, 90), random(-60, -5)), ballMov = (random(-3, 7), random(-40, -10)), in screen percent
  const balls = Array.from({ length: NUM_BALLS }, () => {
    const el = h('div', { class: 'credits-ball', style: `background-image: url("${ballImg}")` });
    ballLayer.appendChild(el);
    return { el, x: random(60, 90), y: random(-60, -5), vx: random(-3, 7), vy: random(-40, -10) };
  });

  const el = h(
    'section',
    { class: 'screen screen--credits' },
    h('div', { class: 'credits-bg', style: `background-image: url("${dataUrl('media/menu/credits/bg.png')}")`, 'aria-hidden': 'true' }),
    ballLayer,
    viewport,
    h(
      'footer',
      { class: 'screen-footer credits-foot' },
      hintBar([{ keys: ['↑', '↓'], pad: ['✥'], label: 'Scroll' }, HINT_BACK]),
      h(
        'div',
        { class: 'screen-actions' },
        h('button', { type: 'button', class: 'btn btn--ghost', dataset: { id: 'licenses' }, onclick: () => pushScreen(createLicensesScreen()) }, 'Open-source licenses'),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => back(), 'data-nav-default': true }, 'Back'),
      ),
    ),
  );

  let raf = 0;
  let last = 0;
  let offset = 0; // px scrolled
  let speed = 0; // extra speed from keys (px/s)
  let dragY: number | null = null;
  const baseSpeed = 38; // px/s (C++: 0.11% of the screen height per frame)
  const reduced = prefersReducedMotion();
  let stepAcc = 0;

  const frame = (t: number) => {
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    const loopHeight = column.scrollHeight;
    if (dragY === null) offset += (reduced ? baseSpeed * 0.5 : baseSpeed + speed) * dt;
    speed *= Math.pow(0.1, dt); // decays after a key press
    if (loopHeight > 0) {
      const start = -viewport.clientHeight * 0.85;
      if (offset > loopHeight) offset = start;
      if (offset < start) offset = start;
    }
    column.style.transform = `translate3d(0, ${-offset}px, 0)`;

    // BALLS (fixed 60 Hz steps like the original Process())
    if (!reduced) {
      stepAcc += dt;
      while (stepAcc >= 1 / 60) {
        stepAcc -= 1 / 60;
        for (const b of balls) {
          b.vy += 0.25; // gravity
          if (b.x > 100 - 4 && b.vx > 0) b.vx = -b.vx * 0.7;
          if (b.x < 0 && b.vx < 0) b.vx = -b.vx * 0.7;
          if (b.y > 100 - 5 && b.vy > 20) b.vy = -b.vy * 0.6;
          if (b.y > 100) {
            b.x = random(60, 90);
            b.y = random(-60, -5);
            b.vx = random(-3, 7);
            b.vy = random(-40, -10);
          }
          b.x += b.vx * 0.05;
          b.y += b.vy * 0.05;
        }
      }
      for (const b of balls) b.el.style.transform = `translate3d(${b.x}vw, ${b.y}vh, 0)`;
    }
    raf = requestAnimationFrame(frame);
  };

  viewport.addEventListener(
    'wheel',
    (e) => {
      offset += e.deltaY;
      e.preventDefault();
    },
    { passive: false },
  );
  viewport.addEventListener('pointerdown', (e) => {
    dragY = e.clientY;
    viewport.setPointerCapture(e.pointerId);
  });
  viewport.addEventListener('pointermove', (e) => {
    if (dragY === null) return;
    offset -= e.clientY - dragY;
    dragY = e.clientY;
  });
  const endDrag = () => (dragY = null);
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);

  return withNav(
    {
      el,
      onShow() {
        offset = -viewport.clientHeight * 0.6;
        last = 0;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      },
      onHide() {
        cancelAnimationFrame(raf);
      },
    },
    {
      onBack: () => back(),
      onAction: (action) => {
        if (action === 'down') speed = Math.min(1200, speed + 420);
        else if (action === 'up') speed = Math.max(-1200, speed - 520);
        else return false;
        return true;
      },
    },
  );
}
