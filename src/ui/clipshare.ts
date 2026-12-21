// NEW: sharing goal clips (recorded by src/app/clips.ts): the share action used by the in-match
// "Share clip" button, and the clip list of the quick match result and career report screens.
// Phones get the system share sheet with the video; desktops download it and copy a caption.
//
// From the clip list, Share asks for the format: Landscape (the recorded 16:9 clip, shared right
// away) or Vertical for TikTok / Reels / Shorts (src/app/clipvertical.ts: made on demand, which
// takes about the clip's length, with progress and Cancel; then "Share vertical clip", a fresh tap
// the system share sheet needs). The in-match button shares the landscape clip straight away.

import { ClipFileName, ClipLabel, ClipScoreline, ClipShareText, ClipShareTitle, FormatClipDuration, GetGoalClips, OnGoalClipsChanged, PendingGoalClips, ReleaseGoalClips, type GoalClip } from '../app/clips';
import { CachedVerticalClip, IsAbortError, MakeVerticalClip, VerticalClipFileName, VerticalClipSupported, type VerticalClip } from '../app/clipvertical';
import { h } from './dom';
import { icon } from './icons';
import { canShareFile, gameUrl, share, type ShareOutcome } from './share';
import { showModal } from './widgets';

const SHARE_ICON = '<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.4M8.3 13.2l7.4 4.4"/>';

export function ShareIcon(className = 'icon'): SVGSVGElement {
  const wrapper = document.createElement('span');
  wrapper.innerHTML = `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHARE_ICON}</svg>`;
  return wrapper.firstElementChild as SVGSVGElement;
}

export function GoalClipFile(clip: GoalClip): File {
  return new File([clip.blob], ClipFileName(clip), { type: clip.mimeType });
}

export function VerticalClipFile(vertical: VerticalClip): File {
  return new File([vertical.blob], VerticalClipFileName(vertical), { type: vertical.mimeType });
}

export interface ShareClipOptions {
  /** called right before the system share sheet opens (not for the download fallback) */
  beforeShareSheet?: () => void;
}

/** shares a clip: system share sheet with the video where possible, else download + copied caption */
export function ShareGoalClip(clip: GoalClip, o: ShareClipOptions = {}): Promise<ShareOutcome> {
  const file = GoalClipFile(clip);
  if (o.beforeShareSheet && canShareFile(file)) {
    try {
      o.beforeShareSheet();
    } catch {
      // sharing matters more
    }
  }
  return share({ kind: 'goal-clip', title: ClipShareTitle(clip.info), text: ClipShareText(clip.info), url: gameUrl({ ref: 'clip' }), file });
}

/** NEW: shares the vertical (9:16) version of a clip (same texts, its own file name) */
export function ShareVerticalClip(clip: GoalClip, vertical: VerticalClip): Promise<ShareOutcome> {
  return share({ kind: 'goal-clip-vertical', title: ClipShareTitle(clip.info), text: ClipShareText(clip.info), url: gameUrl({ ref: 'clip-vertical' }), file: VerticalClipFile(vertical) });
}

const SHAPE_LANDSCAPE = '<svg class="clip-format-shape" viewBox="0 0 40 40" aria-hidden="true"><rect x="3" y="10.5" width="34" height="19" rx="3"/></svg>';
const SHAPE_VERTICAL = '<svg class="clip-format-shape" viewBox="0 0 40 40" aria-hidden="true"><rect x="10.5" y="3" width="19" height="34" rx="3"/></svg>';

function FormatOption(shape: string, title: string, sub: string, onClick: () => void): HTMLButtonElement {
  const art = document.createElement('span');
  art.className = 'clip-format-art';
  art.innerHTML = shape;
  return h('button', { class: 'clip-format', type: 'button', onclick: onClick }, art, h('span', { class: 'clip-format-text' }, h('strong', {}, title), h('small', {}, sub)));
}

/**
 * NEW: asks Landscape or Vertical, then shares. Vertical is made on demand (progress, Cancel), or
 * shared straight away when it was made before. Browsers that cannot make it share the
 * landscape clip directly.
 */
export function OpenClipShareSheet(clip: GoalClip): void {
  if (!VerticalClipSupported(clip)) {
    void ShareGoalClip(clip);
    return;
  }
  let job: AbortController | null = null;
  let previewUrl: string | null = null;
  const release = () => {
    job?.abort();
    job = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  };

  const progressFill = h('span', { class: 'clip-progress-fill' });
  const progressLabel = h('span', { class: 'clip-progress-label' }, 'Making vertical clip…');
  const progress = h(
    'div',
    { class: 'clip-progress', hidden: true },
    h('div', { class: 'clip-progress-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': 'Making vertical clip' }, progressFill),
    h('div', { class: 'clip-progress-row' }, progressLabel, h('small', { class: 'clip-progress-hint' }, 'Takes as long as the clip')),
  );
  const note = h('p', { class: 'clip-sheet-note', 'aria-live': 'polite', hidden: true });
  const ready = h('div', { class: 'clip-ready', hidden: true });

  const landscape = FormatOption(SHAPE_LANDSCAPE, 'Landscape', '16:9 · YouTube, X, WhatsApp', () => {
    modal.close();
    release();
    void ShareGoalClip(clip);
  });
  landscape.setAttribute('data-nav-default', '');
  const vertical = FormatOption(SHAPE_VERTICAL, 'Vertical', CachedVerticalClip(clip) ? '9:16 · made, ready to share' : '9:16 · TikTok, Reels, Shorts', () => {
    const made = CachedVerticalClip(clip);
    if (made) {
      // made before: share straight from this tap
      modal.close();
      release();
      void ShareVerticalClip(clip, made);
      return;
    }
    StartVertical();
  });
  const formats = h('div', { class: 'clip-formats' }, landscape, vertical);

  const modal = showModal({
    title: 'Share goal clip',
    kicker: ClipLabel(clip.info),
    icon: 'share',
    className: 'clip-sheet',
    body: [formats, progress, ready, note],
    actions: [{ label: 'Close', kind: 'ghost', onClick: () => release() }],
    onDismiss: () => release(),
  });
  const closeLabel = modal.el.querySelector<HTMLElement>('.modal-actions .btn span');

  const SetProgress = (fraction: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
    progressFill.style.transform = `scaleX(${pct / 100})`;
    progressFill.parentElement?.setAttribute('aria-valuenow', String(pct));
    progressLabel.textContent = `Making vertical clip… ${pct}%`;
  };

  const ShowReady = (made: VerticalClip) => {
    progress.hidden = true;
    previewUrl = URL.createObjectURL(made.blob);
    const preview = h('video', { class: 'clip-ready-video', src: previewUrl, autoplay: true, muted: true, loop: true, playsinline: true, 'aria-label': 'Vertical clip preview' });
    preview.muted = true;
    const shareBtn = h(
      'button',
      {
        class: 'btn btn--primary clip-ready-share',
        type: 'button',
        onclick: () => {
          modal.close();
          release();
          void ShareVerticalClip(clip, made);
        },
      },
      ShareIcon(),
      h('span', {}, 'Share vertical clip'),
    );
    ready.replaceChildren(preview, h('div', { class: 'clip-ready-side' }, h('strong', { class: 'clip-ready-title' }, 'Vertical clip ready'), h('span', { class: 'clip-ready-sub' }, `${FormatClipDuration(made.duration_ms)} · ${made.width}×${made.height}${made.audio ? '' : ' · no sound'}`), shareBtn));
    ready.hidden = false;
    void preview.play?.()?.catch(() => undefined);
    if (closeLabel) closeLabel.textContent = 'Close';
    modal.scope.Focus(shareBtn, false);
  };

  const StartVertical = () => {
    if (job) return;
    const controller = new AbortController();
    job = controller;
    formats.hidden = true;
    note.hidden = true;
    progress.hidden = false;
    SetProgress(0);
    if (closeLabel) closeLabel.textContent = 'Cancel';
    modal.scope.Focus(modal.el.querySelector<HTMLElement>('.modal-actions .btn'), false);
    MakeVerticalClip(clip, { signal: controller.signal, onProgress: SetProgress }).then(
      (made) => {
        if (job !== controller) return;
        job = null;
        ShowReady(made);
      },
      (e: unknown) => {
        if (job !== controller) return;
        job = null;
        if (IsAbortError(e)) return;
        progress.hidden = true;
        formats.hidden = false;
        vertical.disabled = true;
        note.textContent = 'The vertical clip could not be made in this browser. The landscape one shares fine.';
        note.hidden = false;
        if (closeLabel) closeLabel.textContent = 'Close';
        modal.scope.Focus(landscape, false);
      },
    );
  };
}

export interface GoalClipPanelOptions {
  /** 'menu': .panel (quick match result), 'career': .cc-card (career report) */
  variant: 'menu' | 'career';
  /** dispose() also frees the clips (the screen is the last one to show them) */
  releaseOnDispose?: boolean;
}

export interface GoalClipPanel {
  el: HTMLElement;
  /** call when the screen is hidden: stops listening, frees previews (and the clips) */
  dispose(): void;
}

/**
 * The current match's goal clips with a share button each, or null when there are none (and
 * none being finished). Clips that finish while the screen is open are added.
 */
export function createGoalClipPanel(o: GoalClipPanelOptions): GoalClipPanel | null {
  if (GetGoalClips().length === 0 && PendingGoalClips() === 0) return null;
  const career = o.variant === 'career';
  const list = h('ul', { class: 'clip-list' });
  const status = h('p', { class: 'clip-status', 'aria-live': 'polite' });
  const el = h(
    'section',
    { class: `${career ? 'cc-card' : 'panel'} clip-panel clip-panel--${o.variant}` },
    h('div', { class: 'clip-panel-head' }, career ? h('h3', { class: 'cc-card-title' }, 'Goal clips') : h('h2', { class: 'panel-title' }, 'Goal clips'), h('span', { class: 'clip-panel-hint' })),
    list,
    status,
  );
  const items = new Map<GoalClip, HTMLElement>();
  const previewUrls: string[] = [];

  const card = (clip: GoalClip): HTMLElement => {
    const thumb = h(
      'button',
      { class: 'clip-thumb', type: 'button', 'aria-label': `Play clip: ${ClipLabel(clip.info)}`, style: clip.thumbnail ? `background-image: url("${clip.thumbnail}")` : '' },
      h('span', { class: 'clip-thumb-play' }, icon('play')),
      h('span', { class: 'clip-thumb-time' }, FormatClipDuration(clip.duration_ms)),
    );
    thumb.addEventListener('click', () => {
      // swap the thumbnail for the video itself
      const url = URL.createObjectURL(clip.blob);
      previewUrls.push(url);
      const video = h('video', { class: 'clip-video', src: url, controls: true, autoplay: true, muted: true, playsinline: true, loop: true });
      video.muted = true;
      thumb.replaceWith(video);
      void video.play?.()?.catch(() => undefined);
    });
    const shareBtn = h(
      'button',
      { class: 'btn btn--primary clip-share', type: 'button', onclick: () => OpenClipShareSheet(clip) },
      ShareIcon(),
      h('span', {}, 'Share'),
    );
    return h(
      'li',
      { class: 'clip-card' },
      thumb,
      h('div', { class: 'clip-meta' }, h('strong', { class: 'clip-title' }, ClipLabel(clip.info)), h('span', { class: 'clip-sub' }, ClipScoreline(clip.info))),
      shareBtn,
    );
  };

  const render = () => {
    const clips = GetGoalClips();
    for (const [clip, li] of items) {
      if (!clips.includes(clip)) {
        li.remove();
        items.delete(clip);
      }
    }
    for (const clip of clips) {
      if (items.has(clip)) continue;
      const li = card(clip);
      items.set(clip, li);
      list.appendChild(li);
    }
    const pending = PendingGoalClips();
    status.textContent = pending > 0 ? 'Finishing the last clip…' : '';
    status.hidden = pending === 0;
    el.hidden = clips.length === 0 && pending === 0;
    const hint = el.querySelector('.clip-panel-hint');
    if (hint && clips.length > 0) {
      const sheet = canShareFile(GoalClipFile(clips[0]));
      if (VerticalClipSupported(clips[0])) hint.textContent = sheet ? 'Share landscape, or vertical for TikTok and Reels' : 'Share saves the video (landscape or vertical) and copies a caption';
      else hint.textContent = sheet ? 'Share opens your share sheet' : 'Share saves the video and copies a caption to post with it';
    }
  };

  const off = OnGoalClipsChanged(render);
  render();
  return {
    el,
    dispose: () => {
      off();
      for (const url of previewUrls) URL.revokeObjectURL(url);
      previewUrls.length = 0;
      if (o.releaseOnDispose) ReleaseGoalClips();
    },
  };
}
