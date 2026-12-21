// Match add-ons: optional features that run alongside a match (tutorial coaching, crowd reactions
// and commentary, ...) without touching the session runner. An add-on is a file in src/app/addons/
// that calls RegisterMatchAddon() when imported; src/app/matchaddons.ts imports them all, and the
// runner creates them when a match starts and disposes them when it ends.
//
// (The registry lives in its own module so add-ons can import it without an import cycle.)

import type { Match } from '../game/onthepitch/match';
import type { MatchEvent, MatchSessionOptions } from './matchsession';

export interface MatchAddonContext {
  match: Match;
  options: MatchSessionOptions;
  /** the match overlay element (#match-overlay) to mount on-screen UI in; null without an overlay */
  overlayRoot: HTMLElement | null;
  /** Web Audio context and the master output (respects the game volume); null when audio is off */
  audio: { context: AudioContext; output: AudioNode } | null;
  /** player name by database id (as shown in the match) */
  PlayerName(playerDatabaseID: number): string;
  /** a short message over the pitch (the overlay's toast) */
  Toast(message: string, options?: { kind?: 'info' | 'goal' | 'warn' | 'card'; duration_ms?: number }): void;
}

export interface MatchAddon {
  /** goals, cards, half time, full time (from the stats collector) */
  OnEvent?(event: MatchEvent): void;
  /** every 10 ms simulation step */
  OnStep?(): void;
  /** every rendered frame */
  OnFrame?(): void;
  OnPause?(paused: boolean): void;
  /** the match ended (also called when it was abandoned or failed) */
  Dispose?(): void;
}

/** returns null when the add-on does not apply to this match */
export type MatchAddonFactory = (ctx: MatchAddonContext) => MatchAddon | null;

const factories: { name: string; factory: MatchAddonFactory }[] = [];

export function RegisterMatchAddon(name: string, factory: MatchAddonFactory): void {
  const existing = factories.findIndex((f) => f.name === name);
  if (existing >= 0) factories[existing] = { name, factory };
  else factories.push({ name, factory });
}

export function CreateMatchAddons(ctx: MatchAddonContext): MatchAddon[] {
  const addons: MatchAddon[] = [];
  for (const { name, factory } of factories) {
    try {
      const addon = factory(ctx);
      if (addon) addons.push(addon);
    } catch (e) {
      console.warn(`match add-on ${name} failed to start`, e);
    }
  }
  return addons;
}

/** calls fn on every add-on, isolating failures so one add-on can never break the match */
export function ForEachAddon(addons: MatchAddon[], fn: (addon: MatchAddon) => void): void {
  for (const addon of addons) {
    try {
      fn(addon);
    } catch (e) {
      console.warn('match add-on error', e);
    }
  }
}
