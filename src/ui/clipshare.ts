// NEW: sharing goal clips (recorded by src/app/clips.ts): the share action used by the in-match
// "Share clip" button, and the clip list of the quick match result and career report screens.
// Phones get the system share sheet with the video; desktops download it and copy a caption.

import { ClipFileName, ClipLabel, ClipScoreline, ClipShareText, ClipShareTitle, FormatClipDuration, GetGoalClips, OnGoalClipsChanged, PendingGoalClips, ReleaseGoalClips, type GoalClip } from '../app/clips';
import { h } from './dom';
import { icon } from './icons';
import { canShareFile, gameUrl, share, type ShareOutcome } from './share';

const SHARE_ICON = '<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.4M8.3 13.2l7.4 4.4"/>';

export function ShareIcon(className = 'icon'): SVGSVGElement {
  const wrapper = document.createElement('span');
  wrapper.innerHTML = `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHARE_ICON}</svg>`;
  return wrapper.firstElementChild as SVGSVGElement;
}

export function GoalClipFile(clip: GoalClip): File {
  return new File([clip.blob], ClipFileName(clip), { type: clip.mimeType });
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
      { class: 'btn btn--primary clip-share', type: 'button', onclick: () => void ShareGoalClip(clip) },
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
    if (hint && clips.length > 0) hint.textContent = canShareFile(GoalClipFile(clips[0])) ? 'Share opens your share sheet' : 'Share saves the video and copies a caption to post with it';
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
