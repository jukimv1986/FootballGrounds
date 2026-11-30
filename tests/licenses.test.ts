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
