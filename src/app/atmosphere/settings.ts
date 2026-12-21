// Match atmosphere settings (Settings → Audio), stored in the game configuration like the rest.
// Defaults: crowd reactions on, commentary captions on, spoken commentary off (browser voices can
// sound robotic).

import { GetConfiguration } from '../../game/globals';

export const CONFIG_CROWD_REACTIONS = 'atmosphere_crowd_reactions';
export const CONFIG_COMMENTARY_CAPTIONS = 'commentary_captions';
export const CONFIG_COMMENTARY_SPEECH = 'commentary_speech';
export const CONFIG_COMMENTARY_VOLUME = 'commentary_speech_volume';

export const DEFAULT_COMMENTARY_VOLUME = 0.8;

function Bool(name: string, fallback: boolean): boolean {
  try {
    const config = GetConfiguration();
    if (!config.Exists(name)) return fallback;
    const v = config.Get(name, fallback ? 'true' : 'false').trim().toLowerCase();
    return v === 'true' || v === '1';
  } catch {
    return fallback;
  }
}

export function CrowdReactionsEnabled(): boolean {
  return Bool(CONFIG_CROWD_REACTIONS, true);
}

export function CommentaryCaptionsEnabled(): boolean {
  return Bool(CONFIG_COMMENTARY_CAPTIONS, true);
}

export function SpokenCommentaryEnabled(): boolean {
  return Bool(CONFIG_COMMENTARY_SPEECH, false);
}

export function CommentaryVolume(): number {
  try {
    const v = GetConfiguration().GetReal(CONFIG_COMMENTARY_VOLUME, DEFAULT_COMMENTARY_VOLUME);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_COMMENTARY_VOLUME;
  } catch {
    return DEFAULT_COMMENTARY_VOLUME;
  }
}

/** the game volume (audio_volume, 0 .. 1, default 0.5) */
export function GameVolume(): number {
  try {
    const v = GetConfiguration().GetReal('audio_volume', 0.5);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;
  } catch {
    return 0.5;
  }
}

/** speech synthesis is available in this browser */
export function SpeechAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}
