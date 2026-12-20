// Sharing: goal clips, career cards, challenge links and daily challenge results all go through
// here. Uses the system share sheet (navigator.share, with files where the browser allows it) and
// falls back to downloading the file or copying the text/link, so it works on every browser.

import { track } from './analytics';
import { showToast } from './widgets';

export interface SharePayload {
  title: string;
  text?: string;
  /** link to include; defaults to none (use gameUrl() for a link back to the game) */
  url?: string;
  /** image or video to share (shared as a file where supported, otherwise downloaded) */
  file?: File;
  /** analytics label, e.g. 'goal-clip', 'career-card', 'daily-result' */
  kind: string;
}

export type ShareOutcome = 'shared' | 'downloaded' | 'copied' | 'cancelled' | 'failed';

/** the game's public address (without query/hash), plus optional query parameters */
export function gameUrl(params: Record<string, string> = {}): string {
  if (typeof location === 'undefined') return '';
  const url = new URL(location.pathname, location.origin);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

export function canShareFile(file: File): boolean {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // old browsers / no permission: hidden textarea + execCommand
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function isAbort(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError';
}

/**
 * Shares through the system share sheet when available; otherwise downloads the file and/or copies
 * the text and link, and tells the player with a toast.
 */
export async function share(p: SharePayload): Promise<ShareOutcome> {
  const text = [p.text, p.url].filter(Boolean).join('\n');
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  let outcome: ShareOutcome = 'failed';
  try {
    if (nav && typeof nav.share === 'function') {
      if (p.file && canShareFile(p.file)) {
        await nav.share({ title: p.title, text, files: [p.file] });
        outcome = 'shared';
      } else if (!p.file) {
        await nav.share({ title: p.title, text: p.text, url: p.url });
        outcome = 'shared';
      }
    }
  } catch (e) {
    if (isAbort(e)) outcome = 'cancelled';
  }
  if (outcome === 'failed') {
    if (p.file) {
      downloadBlob(p.file, p.file.name);
      outcome = 'downloaded';
      if (text && (await copyText(text))) showToast('Saved the file and copied the text — paste it with your post', 'success', 3600);
      else showToast(`Saved ${p.file.name}`, 'success');
    } else if (text && (await copyText(text))) {
      outcome = 'copied';
      showToast('Copied to the clipboard', 'success');
    } else {
      showToast('Sharing is not available in this browser', 'warn');
    }
  }
  track('share', { kind: p.kind, outcome });
  return outcome;
}
