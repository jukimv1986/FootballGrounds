// The web build is a static site that can be redeployed while a page is open. A running page
// then still holds the old asset manifest and code, so loading a file or code chunk that the new
// version removed fails. These helpers turn that into a "reload to update" dialog instead of an
// error.

import { FileSystem, IsAssetsUpdatedError } from '../engine/managers/filesystem';
import { h } from './dom';
import { showModal } from './widgets';

export { IsAssetsUpdatedError };

/** a dynamic import() of a code chunk that could not be fetched (renamed or removed by a redeploy, or offline) */
export function IsChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch/i.test(message);
}

/** true when the error means this page is older than the published game */
export async function IsGameUpdatedError(error: unknown): Promise<boolean> {
  if (IsAssetsUpdatedError(error)) return true;
  if (!IsChunkLoadError(error)) return false;
  // code-only updates keep the asset manifest, so a failed chunk counts as an update unless we are offline
  return (await FileSystem.IsOutdated()) || (typeof navigator === 'undefined' || navigator.onLine !== false);
}

export function showGameUpdated(kicker?: string): void {
  showModal({
    kicker,
    title: 'Football Career was updated',
    icon: 'refresh',
    body: [
      h(
        'p',
        {},
        'A new version of the game was published since this page was opened, so some of its files have changed. Reload to play the new version. Your settings and career saves are kept.',
      ),
    ],
    actions: [{ label: 'Reload', kind: 'primary', onClick: () => location.reload() }, { label: 'Later' }],
  });
}
