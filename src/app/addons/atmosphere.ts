// Match add-on: crowd reactions. The home crowd reacts to what happens on the pitch with procedural
// Web Audio sounds (src/app/atmosphere): a tension bed that rises with attacks, roars, oohs,
// groans, applause, whistles, boos and chants, on top of the engine's two crowd loops. Off with
// Settings → Audio → Crowd reactions, or when the game has no audio.

import { CrowdDirector } from '../atmosphere/crowddirector';
import { CrowdMixer } from '../atmosphere/crowdmixer';
import { AcquireMatchWatcher, type MatchMoment, type WatchedMatch } from '../atmosphere/matchwatcher';
import { CrowdReactionsEnabled, GameVolume } from '../atmosphere/settings';
import { RegisterMatchAddon } from '../matchaddonregistry';

/** level of the reactions at the default game volume: a big moment stands 6-12 dB above the engine's crowd loops */
const CROWD_LEVEL = 0.4;

/** `?automation` keeps a log of moments and reactions for browser tests (window.__atmosphereLog) */
function AutomationLog(): unknown[] | null {
  if (typeof window === 'undefined' || !new URLSearchParams(window.location.search).has('automation')) return null;
  const w = window as unknown as { __atmosphereLog?: unknown[] };
  return (w.__atmosphereLog ??= []);
}

RegisterMatchAddon('atmosphere', (ctx) => {
  if (!ctx.audio || !CrowdReactionsEnabled()) return null;
  const match: WatchedMatch = ctx.match; // compile-time check: the port satisfies the view
  const { watcher, release } = AcquireMatchWatcher(match);
  // the engine scales its own sounds by audio_volume before the master gain: follow the same law
  const mixer = new CrowdMixer(ctx.audio.context, ctx.audio.output, { level: () => CROWD_LEVEL * 2 * GameVolume() });
  const director = new CrowdDirector(mixer);
  const log = AutomationLog();
  let logged = 0;
  const unsubscribe = watcher.Subscribe((moment: MatchMoment) => {
    director.OnMoment(moment);
    if (log) {
      log.push({ source: 'moment', ...moment });
      for (; logged < director.log.length; logged++) log.push({ source: 'crowd', ...director.log[logged] });
    }
  });

  let readyLogged = false;
  return {
    OnEvent: (event) => watcher.OnEvent(event),
    OnStep: () => {
      watcher.Step();
      director.Update(ctx.match.GetActualTime_ms(), watcher.GetDanger());
      if (log) {
        for (; logged < director.log.length; logged++) log.push({ source: 'crowd', ...director.log[logged] });
        if (!readyLogged && mixer.IsReady()) {
          readyLogged = true;
          log.push({ source: 'ready', time_ms: ctx.match.GetActualTime_ms(), wall_ms: Math.round(performance.now()) });
        }
      }
    },
    OnFrame: () => mixer.Frame(),
    OnPause: (paused) => mixer.SetPaused(paused),
    Dispose: () => {
      unsubscribe();
      release();
      mixer.Dispose();
    },
  };
});
