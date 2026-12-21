import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { licenseEntries } from '../src/ui/screens/licenses';

const root = new URL('../', import.meta.url).pathname;
const read = (path: string) => readFileSync(root + path, 'utf8');

describe('open-source licenses', () => {
  it('ships the license texts with the web build, identical to the repository copies', () => {
    expect(read('public/licenses/apache-2.0.txt')).toBe(read('LICENSE'));
    expect(read('public/licenses/NOTICE.txt')).toBe(read('NOTICE'));
    expect(read('public/licenses/three.js-mit.txt')).toBe(read('node_modules/three/LICENSE'));
  });

  it('acknowledges every npm dependency bundled in the web build', () => {
    // runtime dependencies end up in the bundle: each ships its license text, in /NOTICE and on the licenses screen
    const shipped: Record<string, string> = { three: 'three.js-mit.txt', 'qrcode-generator': 'qrcode-generator-mit.txt' };
    const deps = Object.keys(JSON.parse(read('package.json')).dependencies as Record<string, string>);
    const entries = licenseEntries();
    for (const dep of deps) {
      const file = shipped[dep];
      expect(file, `${dep}: add its license text to public/licenses/ and to this list`).toBeDefined();
      expect(existsSync(root + 'public/licenses/' + file), file).toBe(true);
      expect(read('NOTICE'), dep).toContain(`public/licenses/${file}`);
      expect(entries.some((e) => e.text?.href.endsWith(`licenses/${file}`)), dep).toBe(true);
    }
  });

  it('ships the qrcode-generator MIT license of the bundled version', () => {
    // the npm package has no LICENSE file: the shipped text is the project's, with the copyright of the code
    const text = read('public/licenses/qrcode-generator-mit.txt');
    const pkg = JSON.parse(read('node_modules/qrcode-generator/package.json')) as { license: string };
    expect(pkg.license).toBe('MIT');
    expect(read('node_modules/qrcode-generator/dist/qrcode.mjs')).toContain('Copyright (c) 2009 Kazuhiko Arase');
    expect(text).toContain('Copyright (c) 2009 Kazuhiko Arase');
    expect(text).toContain('Permission is hereby granted, free of charge');
    expect(text).toContain('The above copyright notice and this permission notice shall be included');
  });

  it('links every license text to a file that exists', () => {
    const entries = licenseEntries();
    expect(entries.map((e) => e.name)).toContain('GameplayFootball');
    for (const e of entries) {
      if (!e.text) continue;
      const path = 'public/' + e.text.href.replace(/^\.?\//, '').replace(/\?.*$/, '');
      expect(existsSync(root + path), `${e.name}: ${e.text.href}`).toBe(true);
    }
  });
});
