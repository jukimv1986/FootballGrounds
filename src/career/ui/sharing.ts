// Sharing a career: the season and legacy cards (previewed in a dialog, then shared as a PNG through
// the system share sheet, or downloaded with the text copied; the card itself carries a QR code of
// the challenge link) and "can you beat my career?" challenge links, plus the other end: a challenge
// link opens the creator with the sharer's start.

import { h } from '../../ui/dom';
import { pushScreen } from '../../ui/router';
import { gameUrl, share, type ShareOutcome } from '../../ui/share';
import { track } from '../../ui/analytics';
import { showModal, showToast } from '../../ui/widgets';
import { challengeFromState, challengerName, decodeChallenge, describeSummary, encodeChallenge } from '../core/challenge';
import { browserStorage, firstFreeSlot } from '../core/save';
import type { CareerApp } from './app';
import { canvasPng, legacyCardData, renderCard, seasonCardData, type CardData } from './card';
import { btn } from './components';
import { createCreatorScreen } from './screens/creator';
import { openCareerMenu } from './screens/menu';

export type ShareFrom = 'season' | 'legacy';

/** the challenge link for this career: same world and start, with what it achieved so far */
export function challengeLink(app: CareerApp, ref: string): string {
  return gameUrl({ career: encodeChallenge(challengeFromState(app.state)), ref });
}

/** "1 goal", "12 clean sheets" from a card tile ("Goals" -> "12") */
function counted(d: CardData, label: string, one: string, many: string): string | null {
  const v = d.tiles.find((t) => t[0] === label)?.[1];
  return v === undefined ? null : `${v} ${v === '1' ? one : many}`;
}

function cardText(d: CardData): { title: string; text: string } {
  const name = `${d.who.first} ${d.who.last}`.trim();
  const scoring = counted(d, 'Goals', 'goal', 'goals') ?? counted(d, 'Clean sheets', 'clean sheet', 'clean sheets');
  if (d.kind === 'season') {
    const second = counted(d, 'Assists', 'assist', 'assists') ?? counted(d, 'Apps', 'app', 'apps');
    const trophy = d.honours.find((x) => x.kind === 'trophy');
    return {
      title: `${name} · ${d.season} · Football Career`,
      text: `My ${d.season} season in Football Career: ${[scoring, second].filter(Boolean).join(', ')} for ${d.clubName}${trophy ? `, and the ${trophy.name}` : ''}. Can you beat my career?`,
    };
  }
  return {
    title: `${name} · career · Football Career`,
    text: `${name} retired after ${d.seasons} ${d.seasons === 1 ? 'season' : 'seasons'}: ${[scoring, counted(d, 'Trophies', 'trophy', 'trophies')].filter(Boolean).join(', ')}, legacy score ${d.score.toLocaleString('en')}. Can you beat my career in Football Career?`,
  };
}

let busy = false;

/** renders the card, previews it in a dialog, and shares it from there */
export async function openCardPreview(app: CareerApp, from: ShareFrom, season?: number): Promise<void> {
  if (busy) return;
  const data = from === 'season' ? seasonCardData(app.state, season ?? app.state.season - 1) : legacyCardData(app.state);
  if (!data) {
    showToast('No record of that season', 'warn');
    return;
  }
  busy = true;
  let blob: Blob;
  try {
    // the card carries a QR code of the same challenge link (ref=qr: analytics tell scans from taps)
    blob = await canvasPng(await renderCard(data, challengeLink(app, 'qr')));
  } catch (e) {
    console.error(e);
    showToast('Could not draw the card in this browser', 'error');
    return;
  } finally {
    busy = false;
  }
  const url = URL.createObjectURL(blob);
  const file = new File([blob], from === 'season' ? 'football-career-season.png' : 'football-career-legacy.png', { type: 'image/png' });
  const { title, text } = cardText(data);
  const link = challengeLink(app, 'card');
  track('career_card_previewed', { card: from });
  const modal = showModal({
    title: data.kind === 'season' ? `Your ${data.season} season` : 'Your legacy',
    kicker: 'Career card',
    icon: 'trophy',
    className: 'cc-card-modal',
    body: [
      h('img', { class: 'cc-card-image', src: url, alt: `${title} — career card`, width: '1080', height: '1350' }),
      h('p', { class: 'cc-card-note' }, 'The card goes out with a challenge link, and its QR code opens the same challenge: friends start with the same player and world, and try to beat you.'),
    ],
    actions: [
      {
        label: 'Share card',
        kind: 'primary',
        // the share sheet must open from the click itself, so everything is ready beforehand
        onClick: () => void share({ kind: 'career-card', title, text, url: link, file }).then((outcome) => track('career_card_shared', { card: from, outcome })),
      },
      { label: 'Close', kind: 'ghost' },
    ],
  });
  // free the preview once the dialog is gone
  const watch = new MutationObserver(() => {
    if (!modal.el.isConnected) {
      watch.disconnect();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });
  if (modal.el.parentElement) watch.observe(modal.el.parentElement, { childList: true });
}

/** shares a "can you beat my career?" link (text + link, no image) */
export async function shareChallenge(app: CareerApp, from: ShareFrom): Promise<ShareOutcome> {
  const s = app.state;
  const setup = challengeFromState(s);
  const name = challengerName(setup);
  const outcome = await share({
    kind: 'challenge-link',
    title: `Can you beat ${name}'s career? · Football Career`,
    text: `Can you beat my Football Career? Start with exactly the same player and world as ${name}${setup.summary ? ` (${describeSummary(setup.summary, { position: s.user.pos })})` : ''} and see how far you get.`,
    url: gameUrl({ career: encodeChallenge(setup), ref: 'challenge' }),
  });
  track('challenge_link_shared', { from, outcome });
  return outcome;
}

/** "Share card" + "Challenge a friend" buttons for the season review and legacy screens */
export function shareActions(app: CareerApp, from: ShareFrom, season?: number): HTMLElement[] {
  return [
    btn('Share card', () => void openCardPreview(app, from, season), 'default', { icon: 'upload', className: 'cc-share-btn' }),
    btn('Challenge a friend', () => void shareChallenge(app, from), 'ghost', { icon: 'people', className: 'cc-share-btn' }),
  ];
}

/**
 * Deep link `?career=<code>` (src/ui/deeplinks.ts): decodes the challenge and opens the career
 * creator with the sharer's start, or explains that the link is broken.
 */
export async function openCareerFromLink(params: URLSearchParams): Promise<void> {
  const setup = decodeChallenge(params.get('career'));
  const source = (params.get('ref') ?? '').replace(/[^a-z0-9_-]/gi, '').substring(0, 24);
  track('challenge_link_opened', { valid: !!setup, source, summary: !!setup?.summary });
  if (!setup) {
    showToast('That challenge link does not work (it may have been cut short). Start your own career from Career mode!', 'warn', 6000);
    return;
  }
  const kv = browserStorage();
  openCareerMenu();
  pushScreen(createCreatorScreen(kv, kv ? firstFreeSlot(kv) : 0, setup));
}
