// Match add-on: gives the goal clip recorder (src/app/clips.ts, src/app/clipsound.ts) the match's
// audio, so clips are recorded with the crowd, ball and whistle sounds. No per-step or per-frame
// work: the recorder taps the master output only while a clip records.

import { ClipRecordingSupported } from '../clips';
import { SetClipAudioSource } from '../clipsound';
import { RegisterMatchAddon } from '../matchaddonregistry';

RegisterMatchAddon('clip-audio', (ctx) => {
  if (!ctx.audio || !ClipRecordingSupported()) return null;
  const { context, output } = ctx.audio;
  SetClipAudioSource(context, output);
  return {
    // a clip still finishing keeps its own tap; later matches set their own source
    Dispose: () => SetClipAudioSource(null, null),
  };
});
