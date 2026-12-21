// Match add-on: commentary. Broadcast-style caption lines under the scoreboard for what happens on
// the pitch (src/app/atmosphere: moments -> commentator -> captions), quiet during goal replays and
// the pause menu, and optionally read aloud with the browser's speech voice. Settings → Audio:
// Commentary captions (on by default), Spoken commentary (beta, off by default).

import { CaptionView, Speaker } from '../atmosphere/captionview';
import { Commentator, type Caption, type CommentaryNames } from '../atmosphere/commentator';
import { SpokenTeamName } from '../atmosphere/lines';
import { AcquireMatchWatcher, type MatchMoment, type WatchedMatch } from '../atmosphere/matchwatcher';
import { CommentaryCaptionsEnabled, CommentaryVolume, GameVolume, SpeechAvailable, SpokenCommentaryEnabled } from '../atmosphere/settings';
import { RegisterMatchAddon, type MatchAddonContext } from '../matchaddonregistry';

interface NamedPlayer {
  GetPlayerData(): { GetDatabaseID(): number; GetLastName?(): string; GetFirstName?(): string };
}

/** surnames by database id (from the squads, else the session's "J. Doe" name) and spoken team names */
function Names(ctx: MatchAddonContext): CommentaryNames {
  const cache = new Map<number, string>();
  const match = ctx.match as unknown as { GetAllTeamPlayers?(teamID: number, players: NamedPlayer[]): unknown };
  const teams: [string, string] = ['Home', 'Away'];
  try {
    const md = ctx.match.GetMatchData();
    teams[0] = SpokenTeamName(md.GetTeamData(0).GetName());
    teams[1] = SpokenTeamName(md.GetTeamData(1).GetName());
  } catch {
    // generic names
  }
  const lookup = (id: number): string => {
    try {
      for (const teamID of [0, 1]) {
        const players: NamedPlayer[] = [];
        match.GetAllTeamPlayers?.(teamID, players);
        for (const p of players) {
          const data = p.GetPlayerData();
          if (data.GetDatabaseID() === id) return data.GetLastName?.() || data.GetFirstName?.() || '';
        }
      }
    } catch {
      // fall through
    }
    const name = ctx.PlayerName(id);
    if (!name || name.startsWith('#')) return '';
    return name.replace(/^\p{L}\.\s+/u, '');
  };
  return {
    Player(id) {
      if (id === undefined) return '';
      let name = cache.get(id);
      if (name === undefined) {
        name = lookup(id);
        cache.set(id, name);
      }
      return name;
    },
    Team: (teamID) => teams[teamID],
  };
}

/** `?automation` keeps the captions for browser tests (window.__commentaryLog) */
function AutomationLog(): unknown[] | null {
  if (typeof window === 'undefined' || !new URLSearchParams(window.location.search).has('automation')) return null;
  const w = window as unknown as { __commentaryLog?: unknown[] };
  return (w.__commentaryLog ??= []);
}

RegisterMatchAddon('commentary', (ctx) => {
  const captions = CommentaryCaptionsEnabled() && ctx.overlayRoot !== null && typeof document !== 'undefined';
  const speech = SpokenCommentaryEnabled() && SpeechAvailable();
  if (!captions && !speech) return null;

  const match: WatchedMatch & { IsGoalScored?(): boolean } = ctx.match;
  const { watcher, release } = AcquireMatchWatcher(match);
  const commentator = new Commentator(Names(ctx), { heroID: ctx.options.lockedPlayerDatabaseID });
  const view = captions && ctx.overlayRoot ? new CaptionView(ctx.overlayRoot) : null;
  const speaker = speech ? new Speaker(() => CommentaryVolume() * Math.min(1, 2 * GameVolume())) : null;
  const log = AutomationLog();
  let userPaused = false;
  let replay = false;
  let ended = false;

  const now = () => ctx.match.GetActualTime_ms();
  const show = (caption: Caption) => {
    view?.Show(caption, now());
    if (caption.speak) speaker?.Say(caption);
    log?.push({ time_ms: now(), minute: ctx.match.GetMatchTime_ms(), text: caption.text, key: caption.key, priority: caption.priority, kind: caption.kind });
  };
  const silence = () => {
    view?.Hide();
    speaker?.Cancel();
    commentator.Interrupt(now());
  };

  const unsubscribe = watcher.Subscribe((moment: MatchMoment) => {
    if (moment.type === 'fulltime') ended = true;
    if (userPaused || replay) return;
    const caption = commentator.OnMoment(moment);
    if (caption) show(caption);
  });

  return {
    OnEvent: (event) => watcher.OnEvent(event),
    OnStep: () => {
      watcher.Step();
      const paused = match.GetPause?.() ?? false;
      // the match only pauses by itself for the goal replay (and at the very end)
      const inReplay = paused && !userPaused && !ended && (match.IsGoalScored?.() ?? true);
      if (inReplay !== replay) {
        replay = inReplay;
        if (replay) silence();
      }
      if (!paused) {
        const caption = commentator.Update(now());
        if (caption) show(caption);
      }
    },
    OnFrame: () => view?.Frame(now()),
    OnPause: (paused) => {
      userPaused = paused;
      if (paused) silence();
    },
    Dispose: () => {
      unsubscribe();
      release();
      view?.Dispose();
      speaker?.Dispose();
    },
  };
});
