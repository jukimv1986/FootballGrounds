// Match add-on: contextual touch buttons. While the touch controls play, every game step works out
// whether the touch player's buttons do ball actions (Pass / Through / Cross / Shoot) or defending
// actions (Press / Keeper / Team press / Tackle), with the same test the human controller uses
// (TouchActionContext in src/game/hid/touch.ts), and relabels the buttons. A change has to hold for
// a few steps first, so a loose ball doesn't make the labels flicker.

import { GetTouchController } from '../../game/hid/controllers';
import type { IHIDevice } from '../../game/hid/ihidevice';
import { TouchActionContext, type HIDTouch, type TouchContext } from '../../game/hid/touch';
import type { Match } from '../../game/onthepitch/match';
import type { Player } from '../../game/onthepitch/player/player';
import { RegisterMatchAddon } from '../matchaddonregistry';

/** game steps (10 ms) a new context must hold before the labels change */
const STABLE_STEPS = 12;

interface WithHID {
  GetHIDevice?(): IHIDevice;
}

/** the player the touch controller currently controls (null if none) */
export function FindTouchPlayer(match: Match, touch: IHIDevice): Player | null {
  const players: Player[] = [];
  for (const teamID of [0, 1]) {
    players.length = 0;
    match.GetActiveTeamPlayers(teamID, players);
    for (const player of players) {
      const controller = player.GetExternalController() as WithHID | null;
      if (controller && typeof controller.GetHIDevice === 'function' && controller.GetHIDevice() === touch) return player;
    }
  }
  return null;
}

/** debounces the raw per-step context */
export class TouchContextFilter {
  protected shown: TouchContext;
  protected candidate: TouchContext;
  protected steps = 0;

  constructor(initial: TouchContext = 'attack', protected stableSteps = STABLE_STEPS) {
    this.shown = initial;
    this.candidate = initial;
  }

  /** feeds one step's raw context; returns the context to show */
  Step(raw: TouchContext): TouchContext {
    if (raw === this.shown) {
      this.candidate = raw;
      this.steps = 0;
    } else if (raw === this.candidate) {
      if (++this.steps >= this.stableSteps) this.shown = raw;
    } else {
      this.candidate = raw;
      this.steps = 1;
      if (this.stableSteps <= 1) this.shown = raw;
    }
    return this.shown;
  }
}

RegisterMatchAddon('touch-context', (ctx) => {
  const touch: HIDTouch | null = GetTouchController();
  if (!touch) return null;
  const match = ctx.match;
  const filter = new TouchContextFilter(touch.GetContext());
  let player: Player | null = null;
  let lookups = 0;

  return {
    OnStep() {
      if (!touch.IsVisible()) return;
      // the controlled player changes on a switch: re-check the cached one cheaply every step
      const controller = player?.GetExternalController() as WithHID | null | undefined;
      if (!player || !controller || controller.GetHIDevice?.() !== touch) {
        // the touch controls aren't playing (another controller is): look again only now and then
        if (player === null && lookups++ % 50 !== 0) return;
        player = FindTouchPlayer(match, touch);
        if (!player) return;
      }
      const opp = match.GetTeam(1 - player.GetTeamID());
      const raw = TouchActionContext({
        designated: match.GetDesignatedPossessionPlayer() === player,
        time_ms: player.GetTimeNeededToGetToBall_ms(),
        oppTime_ms: opp.GetTimeNeededToGetToBall_ms(),
        ballHeight: match.GetBall().Predict(0).coords[2],
      });
      touch.SetContext(filter.Step(raw));
    },
    Dispose() {
      touch.SetContext('attack');
    },
  };
});
