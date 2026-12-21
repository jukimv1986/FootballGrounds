// Renders the procedural crowd sounds (crowdsounds.ts) off the main thread: the match keeps its
// frame rate while a few hundred milliseconds of DSP run here at kick-off. crowdmixer.ts posts one
// job per sound and gets the channels back as transferred Float32Arrays.

import { RenderCrowdSound, type CrowdSoundKind } from './crowdsounds';

export interface CrowdRenderJob {
  id: number;
  kind: CrowdSoundKind;
  variant: number;
  seed: number;
  sampleRate: number;
}

interface WorkerScope {
  onmessage: ((e: MessageEvent<CrowdRenderJob>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (e) => {
  const { id, kind, variant, seed, sampleRate } = e.data;
  try {
    const sound = RenderCrowdSound(kind, variant, seed, sampleRate);
    scope.postMessage({ id, sound }, sound.channels.map((c) => c.buffer as ArrayBuffer));
  } catch (error) {
    scope.postMessage({ id, error: String(error) });
  }
};
