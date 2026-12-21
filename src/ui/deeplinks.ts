// Deep links: shared links open the right screen.
//   ?career=<code>  a "can you beat my career?" challenge: opens the career creator with the sharer's
//                   settings (src/career/index.ts openCareerFromLink)
//   ?daily          the daily challenge (src/ui/screens/daily.ts openDailyChallenge)
// The modules are imported lazily, so a missing one just ignores its link. The parameters are removed
// from the address bar afterwards, so a reload doesn't open the screen again.

import { track } from './analytics';

const careerModules = import.meta.glob<{ openCareerFromLink?: (params: URLSearchParams) => void | Promise<void> }>('../career/index.ts');
const dailyModules = import.meta.glob<{ openDailyChallenge?: () => void | Promise<void> }>('./screens/daily.ts');

const LINK_PARAMS = ['career', 'daily', 'ref'];

export async function handleDeepLink(): Promise<void> {
  if (typeof location === 'undefined') return;
  const params = new URLSearchParams(location.search);
  const source = params.get('ref') ?? '';
  try {
    if (params.has('career')) {
      const mod = await Object.values(careerModules)[0]?.();
      if (mod?.openCareerFromLink) {
        track('deeplink', { kind: 'career', source });
        await mod.openCareerFromLink(params);
      }
    } else if (params.has('daily')) {
      const mod = await Object.values(dailyModules)[0]?.();
      if (mod?.openDailyChallenge) {
        track('deeplink', { kind: 'daily', source });
        await mod.openDailyChallenge();
      }
    }
  } catch (e) {
    console.warn('deep link failed', e);
  } finally {
    if (LINK_PARAMS.some((p) => params.has(p)) && typeof history !== 'undefined') {
      for (const p of LINK_PARAMS) params.delete(p);
      const query = params.toString();
      history.replaceState(history.state, '', location.pathname + (query ? `?${query}` : '') + location.hash);
    }
  }
}
