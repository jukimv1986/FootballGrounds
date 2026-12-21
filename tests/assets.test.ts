import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssetsUpdatedError, FileSystem, IsAssetsUpdatedError } from '../src/engine/managers/filesystem';

const dataRoot = join(__dirname, '..', 'public', 'data');

interface Manifest {
  version: string;
  files: string[];
  hashes: string[];
}
const manifest = JSON.parse(readFileSync(join(dataRoot, 'manifest.json'), 'utf-8')) as Manifest;

function diskFiles(dir = dataRoot): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir).sort()) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...diskFiles(full));
    else out.push(relative(dataRoot, full).split(sep).join('/'));
  }
  return out.filter((f) => f !== 'manifest.json');
}

describe('asset manifest', () => {
  it('lists exactly the files under public/data, with their current content hashes (run node scripts/build-manifest.mjs)', () => {
    expect(manifest.files).toEqual(diskFiles());
    const stale = manifest.files.filter((f, i) => createHash('sha256').update(readFileSync(join(dataRoot, f))).digest('hex').substring(0, 10) !== manifest.hashes[i]);
    expect(stale).toEqual([]);
    expect(manifest.version).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('FileSystem after the game was redeployed', () => {
  afterEach(() => vi.unstubAllGlobals());

  const response = (status: number, body = '') => new Response(status === 200 ? body : null, { status });

  it('versions file URLs with their content hash', () => {
    FileSystem.SetManifest(['media/menu/tvlogo.png', 'media/x.json'], ['abc123', ''], 'v1');
    expect(FileSystem.Url('media/menu/tvlogo.png')).toBe('./data/media/menu/tvlogo.png?v=abc123');
    expect(FileSystem.Url('media/x.json')).toBe('./data/media/x.json');
    expect(FileSystem.Url('media/my file.png')).toBe('./data/media/my%20file.png');
  });

  it('reports a file removed by a newer version as AssetsUpdatedError', async () => {
    FileSystem.SetManifest(['media/textures/adboards/ad_old.png'], ['aaaa'], 'old-version');
    const newer = JSON.stringify({ version: 'new-version', files: ['media/textures/adboards/ad_new.png'], hashes: ['bbbb'] });
    vi.stubGlobal('fetch', async (url: string) => (String(url).includes('manifest.json') ? response(200, newer) : response(404)));
    const error = await FileSystem.Preload(['media/textures/adboards/ad_old.png']).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AssetsUpdatedError);
    expect(IsAssetsUpdatedError(error)).toBe(true);
    expect((error as Error).message).toMatch(/updated.*Reload/);
  });

  it('treats an HTML fallback page served for a missing file like a 404', async () => {
    FileSystem.SetManifest(['media/textures/adboards/ad_old.png'], ['aaaa'], 'old-version');
    const newer = JSON.stringify({ version: 'new-version', files: [], hashes: [] });
    const spaFallback = () => new Response('<!doctype html><title>Football Career</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    vi.stubGlobal('fetch', async (url: string) => (String(url).includes('manifest.json') ? response(200, newer) : spaFallback()));
    const error = await FileSystem.Preload(['media/textures/adboards/ad_old.png']).catch((e: unknown) => e);
    expect(IsAssetsUpdatedError(error)).toBe(true);
  });

  it('shares one download between concurrent loads of the same file (background preload + match start)', async () => {
    FileSystem.SetManifest(['media/shared.json'], ['dddd'], 'v');
    let fetches = 0;
    vi.stubGlobal('fetch', async () => {
      fetches++;
      await new Promise((r) => setTimeout(r, 10));
      return response(200, '{"ok":true}');
    });
    await Promise.all([FileSystem.Preload(['media/shared.json']), FileSystem.Preload(['media/shared.json'])]);
    expect(fetches).toBe(1);
    expect(FileSystem.GetText('media/shared.json')).toBe('{"ok":true}');
    FileSystem.Purge((p) => p === 'media/shared.json');
  });

  it('keeps a plain error for a missing file when the game was not updated', async () => {
    FileSystem.SetManifest(['media/missing.png'], ['cccc'], 'same-version');
    const same = JSON.stringify({ version: 'same-version', files: ['media/missing.png'], hashes: ['cccc'] });
    vi.stubGlobal('fetch', async (url: string) => (String(url).includes('manifest.json') ? response(200, same) : response(404)));
    const error = await FileSystem.Preload(['media/missing.png']).catch((e: unknown) => e);
    expect(IsAssetsUpdatedError(error)).toBe(false);
    expect((error as Error).message).toBe('could not load media/missing.png (404)');
  });
});
