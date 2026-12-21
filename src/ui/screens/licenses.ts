// Open-source licenses: acknowledges the projects Football Career builds on (its match engine is
// an evolution of GameplayFootball) and links the full license texts shipped with the game
// (public/licenses/, public/data/media/fonts/alegreya/OFL.txt). Reached from the credits screen.
// Every npm dependency bundled in the web build is listed here and in /NOTICE (tests/licenses.test.ts).

import { dataUrl, h } from '../dom';
import { withNav } from '../nav';
import { back, type Screen } from '../router';
import { HINT_BACK, button, screenFrame } from '../widgets';

export interface LicenseEntry {
  name: string;
  /** what the game uses it for */
  use: string;
  copyright: string;
  license: string;
  /** project home page */
  url?: string;
  /** full license text shipped with the game */
  text?: { label: string; href: string };
}

const base = (): string => import.meta.env?.BASE_URL ?? '/';
const licenseFile = (file: string): string => `${base()}licenses/${file}`;

export function licenseEntries(): LicenseEntry[] {
  const apache = { label: 'Apache License 2.0', href: licenseFile('apache-2.0.txt') };
  return [
    {
      name: 'GameplayFootball',
      use: 'The original football game our match engine evolved from: physics, match AI, player animations, 3D models and sounds.',
      copyright: 'Bastiaan Konings Schuiling, 2008–2015',
      license: 'Released by its author into the public domain',
      url: 'https://github.com/BazkieBumpercar/GameplayFootball',
    },
    {
      name: 'Google Research Football',
      use: 'Engine changes made when GameplayFootball became a reinforcement-learning environment.',
      copyright: 'Copyright 2019 Google LLC',
      license: 'Apache License, Version 2.0',
      url: 'https://github.com/google-research/football',
      text: apache,
    },
    {
      name: 'GameplayFootball (cross-platform fork)',
      use: 'The maintained C++ version our TypeScript engine was first ported from.',
      copyright: 'vi3itor and contributors',
      license: 'Apache License, Version 2.0',
      url: 'https://github.com/vi3itor/GameplayFootball',
      text: apache,
    },
    {
      name: 'libhungarian',
      use: 'Hungarian-method assignment solver, used to match players to tactical positions.',
      copyright: 'Cyrill Stachniss, 2004',
      license: '“This file may be freely copied and distributed”, provided without warranty',
    },
    {
      name: 'Perlin noise',
      use: 'Coherent noise used to generate the pitch textures.',
      copyright: 'Ken Perlin',
      license: 'Reference implementation, as shipped with GameplayFootball',
    },
    {
      name: 'three.js',
      use: '3D rendering in the browser.',
      copyright: 'Copyright © 2010–2026 three.js authors',
      license: 'MIT License',
      url: 'https://threejs.org/',
      text: { label: 'MIT License', href: licenseFile('three.js-mit.txt') },
    },
    {
      name: 'QR Code Generator for JavaScript',
      use: 'The QR codes on the career cards, which open your challenge when a friend scans them. “QR Code” is a registered trademark of DENSO WAVE INCORPORATED.',
      copyright: 'Copyright © 2009 Kazuhiko Arase',
      license: 'MIT License',
      url: 'https://github.com/kazuhikoarase/qrcode-generator',
      text: { label: 'MIT License', href: licenseFile('qrcode-generator-mit.txt') },
    },
    {
      name: 'Alegreya Sans and Alegreya Sans SC',
      use: 'The typeface of the menus, broadcast graphics and career screens.',
      copyright: 'Copyright © 2011 Juan Pablo del Peral (Huerta Tipográfica), Reserved Font Names “Alegreya” and “Alegreya SC”',
      license: 'SIL Open Font License, Version 1.1',
      url: 'https://www.huertatipografica.com/',
      text: { label: 'SIL Open Font License 1.1', href: dataUrl('media/fonts/alegreya/OFL.txt') },
    },
  ];
}

function entryCard(e: LicenseEntry): HTMLElement {
  return h(
    'article',
    { class: 'license-entry' },
    h('h2', { class: 'license-name' }, e.name),
    h('p', { class: 'license-use' }, e.use),
    h(
      'dl',
      { class: 'license-meta' },
      h('dt', {}, 'Copyright'),
      h('dd', {}, e.copyright),
      h('dt', {}, 'License'),
      h('dd', {}, e.license),
    ),
    e.url || e.text
      ? h(
          'p',
          { class: 'license-links' },
          e.url ? h('a', { href: e.url, target: '_blank', rel: 'noopener noreferrer' }, 'Project page') : null,
          e.text ? h('a', { href: e.text.href, target: '_blank', rel: 'noopener' }, `Read the ${e.text.label}`) : null,
        )
      : null,
  );
}

export function createLicensesScreen(): Screen {
  const panel = h(
    'div',
    { class: 'panel licenses-panel' },
    h(
      'p',
      { class: 'licenses-intro' },
      'Football Career is made by Mandarina Games. Its match engine is an evolution of the open-source game GameplayFootball: rewritten in TypeScript for the browser and extended with a career mode, new menus, broadcast graphics, clubs and art. We gratefully acknowledge the projects below. Their licenses apply to the parts of Football Career that derive from them.',
    ),
    ...licenseEntries().map(entryCard),
    h('p', { class: 'licenses-notice' }, h('a', { href: licenseFile('NOTICE.txt'), target: '_blank', rel: 'noopener' }, 'Read the full NOTICE file')),
  );

  const el = screenFrame({
    id: 'licenses',
    kicker: 'Credits',
    title: 'Open-source licenses',
    onBack: () => back(),
    background: 'city',
    body: [panel],
    hints: [{ keys: ['↑', '↓'], pad: ['✥'], label: 'Scroll' }, HINT_BACK],
    actions: [button('Back', () => back(), { kind: 'ghost', attrs: { 'data-nav-default': true } })],
  });
  const body = el.querySelector('.screen-body') as HTMLElement;
  // ↑/↓ scroll the page; repeated presses accumulate onto the running smooth scroll
  let target = -1;
  const scrollStep = (delta: number) => {
    const from = target >= 0 && Math.abs(body.scrollTop - target) > 1 ? target : body.scrollTop;
    target = Math.max(0, Math.min(body.scrollHeight - body.clientHeight, from + delta));
    body.scrollTo({ top: target, behavior: 'smooth' });
  };

  return withNav(
    { el },
    {
      onBack: () => back(),
      onAction: (action) => {
        if (action !== 'up' && action !== 'down') return false;
        scrollStep(action === 'down' ? 160 : -160);
        return true;
      },
    },
  );
}
