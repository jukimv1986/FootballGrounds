// Plays the procedural crowd reactions (crowdsounds.ts) through Web Audio for one match.
//
//   one-shots ─┐                       ┌─ dry ──────────────┐
//   tension ───┼─> reactions bus ──────┤                    ├─> volume ─> limiter ─> pause fader ─> game output
//   chant ─────┘                       └─ stadium reverb ───┘                   (+ makeup trim)
//
//  - the sounds are rendered once (the first match; later ones reuse them), in a Web Worker when
//    possible (crowdworker.ts), else on the main thread one sound per idle slot; a reaction asked
//    for before its buffer exists is simply skipped (the first ones needed are rendered first)
//  - every one-shot gets a random variant (never the same twice running), playback rate and gain,
//    so repeated reactions never sound like the same sample
//  - the reverb is a generated stadium impulse response (early reflections off the stands and a
//    1.5 s tail that darkens as it decays); the limiter keeps stacked reactions from clipping
//  - `level()` follows the game volume like the engine's own sounds (they scale with audio_volume
//    before the master gain), so the crowd keeps its balance with the ball and whistle at any volume

import { CROWD_SAMPLE_RATE, CROWD_SOUND_KINDS, KIND_VARIANTS, RenderCrowdSound, type CrowdSoundKind, type RenderedSound } from './crowdsounds';
import type { CrowdRenderJob } from './crowdworker';
import { Clamp, Mulberry32, Range, Smoothstep, type Rng } from './dsp';

export interface PlayOptions {
  /** 0 .. 1 intensity (1 = the loudest this kind is meant to be) */
  gain: number;
  /** start after this many seconds */
  delay?: number;
  /** the away section: further away (low passed) and off to one side */
  distant?: boolean;
  /** playback rate (pitch and speed); default a random 0.95 .. 1.05 */
  rate?: number;
}

/** what the crowd director drives (CrowdMixer, or a fake in tests) */
export interface CrowdOutput {
  /** false when the sound is not rendered yet or too many reactions are playing */
  Play(kind: CrowdSoundKind, options: PlayOptions): boolean;
  /** continuous tension of the home end, 0 .. 1 (the babble bed rises with an attack) */
  SetTension(level: number): void;
  StartChant(gain: number): boolean;
  StopChant(fade_s?: number): void;
  IsChanting(): boolean;
  /** fades out what is playing (e.g. an away goal silences the home end) */
  Hush(fade_s?: number): void;
}

/** how loud intensity 1 is for each kind (relative to the normalized renders) */
const KIND_GAIN: Record<CrowdSoundKind, number> = {
  roar: 1,
  cheer: 0.8,
  ooh: 0.85,
  groan: 0.75,
  applause: 0.8,
  whistles: 0.8,
  boo: 0.7,
  chant: 0.75,
  tension: 0.75,
};

/** sounds a match renders first (kick-off applause, the tension bed, the commonest reactions) */
const RENDER_ORDER: CrowdSoundKind[] = ['applause', 'tension', 'ooh', 'groan', 'roar', 'cheer', 'whistles', 'boo', 'chant'];

const MAX_VOICES = 10;
const REVERB_WET = 0.28;
/**
 * The Web Audio compressor adds a fixed makeup gain derived from its curve (Chromium, WebKit and
 * Gecko share the implementation): measured 1.65x for the limiter settings below. It is taken back
 * out, so the limiter only ever lowers the level (about -9 dBFS at most for sustained sound).
 */
const LIMITER_MAKEUP = 1.65;

/** a generated stadium impulse response (stereo, at the context's sample rate) */
export function StadiumImpulse(sampleRate: number, seed = 7, duration_s = 1.5): Float32Array[] {
  const rng = Mulberry32(seed);
  const n = Math.max(1, Math.round(duration_s * sampleRate));
  const t60 = 1.8;
  const tau = t60 / 6.91;
  const pre = Math.round(0.016 * sampleRate);
  const channels = [new Float32Array(n), new Float32Array(n)];
  for (const ch of channels) {
    // early reflections off the stands and the roof
    for (let k = 0; k < 10; k++) {
      const t = Range(rng, 0.018, 0.12);
      const i = Math.min(n - 1, Math.round(t * sampleRate));
      ch[i] += Range(rng, 0.2, 0.55) * (rng() < 0.5 ? -1 : 1) * Math.exp(-t / tau);
    }
    // diffuse tail, darker as it decays (a one-pole low pass closing over time)
    let lp = 0;
    for (let i = pre; i < n; i++) {
      const t = i / sampleRate;
      const damp = 0.2 + 0.75 * Math.min(1, t / duration_s);
      const x = (rng() * 2 - 1) * Math.exp(-t / tau) * Smoothstep(pre, pre + 0.06 * sampleRate, i);
      lp = lp * damp + x * (1 - damp);
      ch[i] += lp * 1.6;
    }
    // fade out the last bit (no truncation click)
    const fade = Math.round(0.1 * sampleRate);
    for (let i = 0; i < fade && i < n; i++) ch[n - 1 - i] *= i / fade;
  }
  // unit energy per channel: the wet signal is about as loud as the dry one before REVERB_WET
  for (const ch of channels) {
    let e = 0;
    for (let i = 0; i < n; i++) e += ch[i] * ch[i];
    const k = e > 0 ? 1 / Math.sqrt(e) : 1;
    for (let i = 0; i < n; i++) ch[i] *= k;
  }
  return channels;
}

/**
 * Rendered sounds per audio context: the game keeps one context for every match, so the second
 * and later matches start with their crowd ready (about 10 MB of 24 kHz buffers stay in memory)
 */
const renderedSets = new WeakMap<BaseAudioContext, Map<CrowdSoundKind, AudioBuffer[]>>();

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  kind: CrowdSoundKind;
  ends: number;
}

export interface CrowdMixerOptions {
  /** overall level, read every frame (the game volume) */
  level: () => number;
  seed?: number;
  /** render in a Web Worker when available (default true) */
  useWorker?: boolean;
}

export class CrowdMixer implements CrowdOutput {
  protected ctx: AudioContext;
  protected input: GainNode;
  protected volume: GainNode;
  protected limiter: DynamicsCompressorNode;
  protected fader: GainNode;
  protected nodes: AudioNode[] = [];
  protected buffers = new Map<CrowdSoundKind, AudioBuffer[]>();
  protected lastVariant = new Map<CrowdSoundKind, number>();
  protected voices: Voice[] = [];
  protected rng: Rng;
  protected seed: number;
  protected options: CrowdMixerOptions;
  protected appliedLevel = -1;
  protected worker: Worker | null = null;
  protected pending = new Map<number, CrowdRenderJob>();
  protected queue: CrowdRenderJob[] = [];
  protected idleTimer: ReturnType<typeof setTimeout> | null = null;
  protected disposed = false;
  // tension bed
  protected tensionSource: AudioBufferSourceNode | null = null;
  protected tensionFilter: BiquadFilterNode | null = null;
  protected tensionGain: GainNode | null = null;
  protected tension = 0;
  // chant
  protected chant: Voice | null = null;

  constructor(ctx: AudioContext, output: AudioNode, options: CrowdMixerOptions) {
    this.ctx = ctx;
    this.options = options;
    this.seed = options.seed ?? Math.floor(Math.random() * 1e6);
    this.rng = Mulberry32(this.seed ^ 0x5bd1e995);

    this.input = ctx.createGain();
    this.volume = ctx.createGain();
    this.volume.gain.value = 0;
    const dry = ctx.createGain();
    const reverb = ctx.createConvolver();
    reverb.normalize = false;
    const ir = StadiumImpulse(ctx.sampleRate, this.seed);
    const irBuffer = ctx.createBuffer(2, ir[0].length, ctx.sampleRate);
    irBuffer.copyToChannel(ir[0] as Float32Array<ArrayBuffer>, 0);
    irBuffer.copyToChannel(ir[1] as Float32Array<ArrayBuffer>, 1);
    reverb.buffer = irBuffer;
    const wet = ctx.createGain();
    wet.gain.value = REVERB_WET;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.25;
    const trim = ctx.createGain();
    trim.gain.value = 1 / LIMITER_MAKEUP;
    this.fader = ctx.createGain();

    this.input.connect(dry).connect(this.volume);
    this.input.connect(reverb).connect(wet).connect(this.volume);
    this.volume.connect(this.limiter).connect(trim).connect(this.fader).connect(output);
    this.nodes.push(this.input, dry, reverb, wet, this.volume, this.limiter, trim, this.fader);
    this.Frame();
    this.StartRendering(options.useWorker !== false);
  }

  // ----- rendering

  protected StartRendering(useWorker: boolean): void {
    // the previous match's sounds, when this context rendered a full set already
    const cached = renderedSets.get(this.ctx);
    if (cached) {
      for (const [kind, list] of cached) for (const buffer of list) this.AddAudioBuffer(kind, buffer);
      return;
    }
    let id = 0;
    for (const kind of RENDER_ORDER) {
      for (let v = 0; v < KIND_VARIANTS[kind]; v++) this.queue.push({ id: ++id, kind, variant: v, seed: this.seed, sampleRate: CROWD_SAMPLE_RATE });
    }
    if (useWorker && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./crowdworker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<{ id: number; sound?: RenderedSound; error?: string }>) => this.OnRendered(e.data.id, e.data.sound ?? null);
        this.worker.onerror = (e) => {
          e.preventDefault?.();
          this.FallBackToMainThread();
        };
        for (const job of this.queue) {
          this.pending.set(job.id, job);
          this.worker.postMessage(job);
        }
        this.queue = [];
        return;
      } catch {
        this.worker = null;
      }
    }
    this.ScheduleIdleRender(400);
  }

  /** the worker failed (e.g. offline before its script was cached): render what is left here */
  protected FallBackToMainThread(): void {
    if (this.disposed || !this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.queue = [...this.pending.values(), ...this.queue].sort((a, b) => a.id - b.id);
    this.pending.clear();
    this.ScheduleIdleRender(100);
  }

  /** main thread rendering: one sound per idle slot */
  protected ScheduleIdleRender(delay_ms: number): void {
    if (this.disposed || this.idleTimer || this.queue.length === 0) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      const run = () => {
        const job = this.queue.shift();
        if (!job || this.disposed) return;
        let sound: RenderedSound | null = null;
        try {
          sound = RenderCrowdSound(job.kind, job.variant, job.seed, job.sampleRate);
        } catch (e) {
          console.warn('crowd sound render failed', e);
        }
        this.AddBuffer(job.kind, sound);
        this.ScheduleIdleRender(60);
      };
      const ric = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) ric(run, { timeout: 500 });
      else run();
    }, delay_ms);
  }

  protected OnRendered(id: number, sound: RenderedSound | null): void {
    const job = this.pending.get(id);
    this.pending.delete(id);
    if (!job || this.disposed) return;
    this.AddBuffer(job.kind, sound);
    if (this.pending.size === 0 && this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  protected AddBuffer(kind: CrowdSoundKind, sound: RenderedSound | null): void {
    if (!sound || this.disposed) return;
    const buffer = this.ctx.createBuffer(sound.channels.length, sound.channels[0].length, sound.sampleRate);
    sound.channels.forEach((ch, i) => buffer.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
    this.AddAudioBuffer(kind, buffer);
    // a complete set is kept for the next match on this context
    const total = CROWD_SOUND_KINDS.reduce((n, k) => n + KIND_VARIANTS[k], 0);
    let have = 0;
    for (const list of this.buffers.values()) have += list.length;
    if (have === total) renderedSets.set(this.ctx, new Map([...this.buffers].map(([k, list]) => [k, [...list]])));
  }

  protected AddAudioBuffer(kind: CrowdSoundKind, buffer: AudioBuffer): void {
    const list = this.buffers.get(kind) ?? [];
    list.push(buffer);
    this.buffers.set(kind, list);
    if (kind === 'tension') this.StartTension(buffer);
  }

  /** every kind has at least one buffer */
  IsReady(kind?: CrowdSoundKind): boolean {
    if (kind) return (this.buffers.get(kind)?.length ?? 0) > 0;
    return CROWD_SOUND_KINDS.every((k) => (this.buffers.get(k)?.length ?? 0) > 0);
  }

  // ----- playback

  protected PickBuffer(kind: CrowdSoundKind): AudioBuffer | null {
    const list = this.buffers.get(kind);
    if (!list || list.length === 0) return null;
    let i = Math.floor(this.rng() * list.length);
    if (list.length > 1 && i === this.lastVariant.get(kind)) i = (i + 1 + Math.floor(this.rng() * (list.length - 1))) % list.length;
    this.lastVariant.set(kind, i);
    return list[i];
  }

  protected Prune(): void {
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => v.ends > now);
  }

  Play(kind: CrowdSoundKind, options: PlayOptions): boolean {
    if (this.disposed || options.gain <= 0) return false;
    const buffer = this.PickBuffer(kind);
    if (!buffer) return false;
    this.Prune();
    if (this.voices.length >= MAX_VOICES && kind !== 'roar') return false;
    const ctx = this.ctx;
    const rate = options.rate ?? Range(this.rng, 0.95, 1.05);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = Clamp(options.gain, 0, 1.2) * KIND_GAIN[kind] * Range(this.rng, 0.9, 1.08);
    let last: AudioNode = source;
    const extra: AudioNode[] = [];
    if (options.distant) {
      // the away end: duller and off to one side
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1500;
      last.connect(lp);
      last = lp;
      extra.push(lp);
      if (typeof ctx.createStereoPanner === 'function') {
        const pan = ctx.createStereoPanner();
        pan.pan.value = 0.55;
        last.connect(pan);
        last = pan;
        extra.push(pan);
      }
    }
    last.connect(gain).connect(this.input);
    const start = ctx.currentTime + Math.max(0, options.delay ?? 0);
    source.start(start);
    const ends = start + buffer.duration / rate + 0.05;
    const voice: Voice = { source, gain, kind, ends };
    this.voices.push(voice);
    source.onended = () => {
      for (const node of [source, gain, ...extra]) {
        try {
          node.disconnect();
        } catch {
          // already disconnected
        }
      }
    };
    return true;
  }

  protected StartTension(buffer: AudioBuffer): void {
    if (this.tensionSource || this.disposed) return;
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 800;
    filter.Q.value = 0.5;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.input);
    // start somewhere in the loop: two matches never line up
    source.start(ctx.currentTime, this.rng() * buffer.duration);
    this.tensionSource = source;
    this.tensionFilter = filter;
    this.tensionGain = gain;
    this.nodes.push(source, filter, gain);
    this.ApplyTension();
  }

  SetTension(level: number): void {
    const t = Clamp(level, 0, 1);
    if (Math.abs(t - this.tension) < 0.01) return;
    this.tension = t;
    this.ApplyTension();
  }

  protected ApplyTension(): void {
    if (!this.tensionGain || !this.tensionFilter || !this.tensionSource) return;
    const now = this.ctx.currentTime;
    const t = this.tension;
    // quiet below a murmur; rises faster than it falls back (setTargetAtTime from the current value)
    this.tensionGain.gain.setTargetAtTime(Math.pow(t, 1.6) * KIND_GAIN.tension, now, 0.35);
    this.tensionFilter.frequency.setTargetAtTime(700 * Math.pow(4000 / 700, t), now, 0.35);
    this.tensionSource.playbackRate.setTargetAtTime(0.97 + 0.09 * t, now, 0.5);
  }

  StartChant(gain: number): boolean {
    if (this.chant && this.chant.ends > this.ctx.currentTime) return false;
    const buffer = this.PickBuffer('chant');
    if (!buffer || this.disposed) return false;
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const rate = Range(this.rng, 0.98, 1.02);
    source.playbackRate.value = rate;
    const g = ctx.createGain();
    const level = Clamp(gain, 0, 1) * KIND_GAIN.chant;
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(level, ctx.currentTime + 0.6);
    source.connect(g).connect(this.input);
    source.start();
    const voice: Voice = { source, gain: g, kind: 'chant', ends: ctx.currentTime + buffer.duration / rate };
    this.chant = voice;
    source.onended = () => {
      if (this.chant === voice) this.chant = null;
      try {
        source.disconnect();
        g.disconnect();
      } catch {
        // already disconnected
      }
    };
    return true;
  }

  StopChant(fade_s = 1.2): void {
    const chant = this.chant;
    if (!chant) return;
    this.chant = null;
    this.FadeVoice(chant, fade_s);
  }

  IsChanting(): boolean {
    return this.chant !== null && this.chant.ends > this.ctx.currentTime;
  }

  protected FadeVoice(voice: Voice, fade_s: number): void {
    const now = this.ctx.currentTime;
    try {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, Math.max(0.01, fade_s / 4));
      voice.source.stop(now + fade_s + 0.05);
    } catch {
      // already stopped
    }
  }

  Hush(fade_s = 0.8): void {
    this.Prune();
    for (const voice of this.voices) this.FadeVoice(voice, fade_s);
    this.voices = [];
    this.StopChant(fade_s);
  }

  /** call every frame: follows the game volume */
  Frame(): void {
    const level = Math.max(0, this.options.level());
    if (Math.abs(level - this.appliedLevel) > 1e-3) {
      this.appliedLevel = level;
      this.volume.gain.setTargetAtTime(level, this.ctx.currentTime, 0.05);
    }
  }

  /** the pause menu: fade everything out (and back in) */
  SetPaused(paused: boolean): void {
    if (this.disposed) return;
    this.fader.gain.setTargetAtTime(paused ? 0 : 1, this.ctx.currentTime, paused ? 0.08 : 0.2);
  }

  Dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.worker?.terminate();
    this.worker = null;
    this.queue = [];
    this.pending.clear();
    const now = this.ctx.currentTime;
    this.fader.gain.cancelScheduledValues(now);
    this.fader.gain.setTargetAtTime(0, now, 0.1);
    const nodes = [...this.nodes, ...this.voices.flatMap((v) => [v.source, v.gain])];
    if (this.chant) nodes.push(this.chant.source, this.chant.gain);
    // let the fade finish, then release everything
    setTimeout(() => {
      for (const node of nodes) {
        try {
          if (typeof AudioScheduledSourceNode !== 'undefined' && node instanceof AudioScheduledSourceNode) node.stop();
        } catch {
          // not started / already stopped
        }
        try {
          node.disconnect();
        } catch {
          // already disconnected
        }
      }
    }, 600);
    this.voices = [];
    this.chant = null;
    this.buffers.clear();
  }
}
