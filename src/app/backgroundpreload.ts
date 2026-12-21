// NEW: downloads and decodes the match files in the background while the player is in the menus,
// so the first match starts without the long loading bar. Starts once the title screen is idle,
// uses few parallel requests, and is skipped when the browser asks to save data or the connection
// is very slow. A match started meanwhile simply shares the downloads in progress (FileSystem).

import { FileSystem } from '../engine/managers/filesystem';
import { CollectMatchAssets, MATCH_ASSETS } from './matchsessionrunner';
import { track } from '../ui/analytics';

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

let started = false;

function ShouldPreload(): boolean {
  if (typeof navigator === 'undefined' || FileSystem.syncReader) return false;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  if (connection?.saveData) return false;
  if (connection?.effectiveType && /(^|-)2g$/.test(connection.effectiveType)) return false;
  return true;
}

function WhenIdle(delay_ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => {
      const ric = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) ric(() => resolve(), { timeout: 3000 });
      else resolve();
    }, delay_ms);
  });
}

/** call once the menus are on screen */
export function StartBackgroundPreload(delay_ms = 1500): void {
  if (started || !ShouldPreload()) return;
  started = true;
  void (async () => {
    await WhenIdle(delay_ms);
    const start = performance.now();
    try {
      // team kits/crests are added by the match itself; this is everything every match needs
      await FileSystem.Preload(CollectMatchAssets(null, MATCH_ASSETS), undefined, 3);
      // club crests and kits: only fetched (into the HTTP / service worker cache), decoded when a match
      // between those clubs starts; together with the above this makes every quick match playable offline
      const clubFiles = FileSystem.ListFiles('databases/default').filter((f) => /\.(png|jpe?g)$/i.test(f) && !FileSystem.IsLoaded(f));
      for (const f of clubFiles) await fetch(FileSystem.Url(f)).then((r) => r.blob()).catch(() => undefined);
      track('preload_done', { seconds: Math.round((performance.now() - start) / 1000) });
    } catch (e) {
      // a failed file is loaded again (and reported) when a match needs it
      console.warn('background preload stopped', e);
    }
  })();
}
