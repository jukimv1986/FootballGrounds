// Procedural crowd sounds for the match atmosphere (no recordings): every reaction is rendered once
// per match into a buffer (crowdmixer.ts plays them through Web Audio with reverb and variation).
//
//  - voices: a crowd shouting a vowel is an ensemble of glottal-pulse voices (log-uniform pitches,
//    staggered onsets, individual drift, vibrato and shimmer) summed and shaped by time-varying
//    vowel formants (three band passes), plus breath noise through the same formants and a
//    broadband "wash" of distant voices. Roar ("yeah"), cheer ("hey"), ooh, groan ("aww") and boo
//    differ in vowel path, pitch contour and envelope; the tension loop is a babble of syllables.
//  - claps: a bank of short resonant noise bursts; applause is 170 clappers with their own tempo,
//    loudness and stop time; rhythmic chants are synchronised claps with human timing
//    spread, a bass drum and (one variant) a sung melody.
//  - whistles: sine whistlers with glides, trills and wolf whistles plus breath noise.
//
// Everything is mono or stereo Float32 at 24 kHz (crowds have little energy above 10 kHz, which
// halves the render time and memory), deterministic for a seed, normalized to a per-kind loudness
// with a peak ceiling, so playback gains are calibrated in one place (crowdmixer.ts).

import {
  Biquad,
  Curve,
  FadeEdges,
  Gaussian,
  GlottalTable,
  MakeLoop,
  MaxShortTermRms,
  MixVowel,
  Mulberry32,
  NormalizeLoudness,
  PinkNoise,
  Range,
  SineTable,
  Smoothstep,
  TABLE_SIZE,
  TableAt,
  VOWELS,
  type Rng,
  type Vowel,
} from './dsp';

export const CROWD_SAMPLE_RATE = 24000;

export type CrowdSoundKind = 'roar' | 'cheer' | 'ooh' | 'groan' | 'applause' | 'whistles' | 'boo' | 'chant' | 'tension';

export const CROWD_SOUND_KINDS: readonly CrowdSoundKind[] = ['tension', 'roar', 'ooh', 'groan', 'applause', 'cheer', 'whistles', 'boo', 'chant'];

export interface RenderedSound {
  kind: CrowdSoundKind;
  sampleRate: number;
  channels: Float32Array[];
  /** loops seamlessly (the tension bed) */
  loop: boolean;
}

/** loudest-300ms RMS each kind is normalized to (playback gains are relative to these) */
export const KIND_LOUDNESS: Record<CrowdSoundKind, number> = {
  roar: 0.3,
  cheer: 0.24,
  ooh: 0.26,
  groan: 0.22,
  applause: 0.2,
  whistles: 0.15,
  boo: 0.2,
  chant: 0.2,
  tension: 0.2,
};

/** how many variants of each kind a match renders (played in turn, never the same twice running) */
export const KIND_VARIANTS: Record<CrowdSoundKind, number> = {
  tension: 1,
  roar: 2,
  ooh: 3,
  groan: 2,
  applause: 2,
  cheer: 2,
  whistles: 2,
  boo: 1,
  chant: 3,
};

let glottal: Float32Array | null = null;
let sine: Float32Array | null = null;
function Glottal(): Float32Array {
  return (glottal ??= GlottalTable());
}
function Sine(): Float32Array {
  return (sine ??= SineTable());
}

// ----- voice ensembles

type TimeFn = (tn: number, t: number) => number;

interface Note {
  t0: number;
  t1: number;
  /** pitch multiplier of the base */
  mult: number;
}

interface EnsembleSpec {
  duration_s: number;
  voices: number;
  /** f0 ranges (Hz), picked log-uniformly */
  male: [number, number];
  female: [number, number];
  femaleShare: number;
  /** shared pitch multiplier (tn: 0 .. 1 over the duration, t: seconds) */
  pitch: TimeFn;
  /** shared amplitude */
  amp: TimeFn;
  /** shared vowel */
  vowel: (tn: number, t: number) => Vowel;
  /** voice start delays and attack times (s) */
  onset: [number, number];
  attack: [number, number];
  /** voices stop at a random point in the last `dropout` fraction (0: all hold to the end) */
  dropout: number;
  release_s: number;
  /** individual slow pitch deviation (fraction), vibrato depth, amplitude shimmer depth */
  spread: number;
  vibrato: number;
  shimmer: number;
  /** breath noise through the formants and broadband wash, relative to the voiced part */
  breath: number;
  wash: number;
  /** formant bandwidths (Hz) and gains */
  bandwidths?: [number, number, number];
  formantGains?: [number, number, number];
  /** babble: voices speak in syllables instead of holding the vowel */
  syllables?: { on: [number, number]; off: [number, number]; glide: number };
  /** singing: every voice follows these notes (base pitch), with a little timing spread */
  notes?: { base: number; list: Note[]; jitter_s: number; detune: number };
  /** wash band (Hz) */
  washBand?: [number, number];
  /** output band (Hz): crowds heard from the pitch have little below ~200 Hz or above ~5 kHz */
  highpass?: number;
  lowpass?: number;
}

/** control rate: envelopes, pitch and formants update every 64 samples (index = sample >> 6) */
const BLOCK = 64;

/** a shared time function sampled once per block (index = sample >> 6), plus one block past the end */
function BlockCurve(fn: TimeFn, n: number, sr: number): Float32Array {
  const blocks = (n >> 6) + 2;
  const out = new Float32Array(blocks);
  for (let b = 0; b < blocks; b++) {
    const i = Math.min(n, b * BLOCK);
    out[b] = fn(i / n, i / sr);
  }
  return out;
}

/** a block curve expanded to every sample (linear between blocks) */
function SampleCurve(blocks: Float32Array, n: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const b = i >> 6;
    const f = (i & 63) / BLOCK;
    out[i] = blocks[b] + (blocks[b + 1] - blocks[b]) * f;
  }
  return out;
}

/** the voiced sum of the ensemble (before formants) */
function RenderVoices(spec: EnsembleSpec, rng: Rng, sr: number, ampBlocks: Float32Array): Float32Array {
  const n = Math.max(1, Math.round(spec.duration_s * sr));
  const src = new Float32Array(n);
  const table = Glottal();
  const size = TABLE_SIZE;
  const TAU = 2 * Math.PI;
  const pitchBlocks = BlockCurve(spec.pitch, n, sr);

  for (let v = 0; v < spec.voices; v++) {
    const female = rng() < spec.femaleShare;
    let f0: number;
    if (spec.notes) {
      // unison singing: everyone on the tune, some an octave down, slightly out of tune
      const octave = rng() < 0.35 ? 0.5 : 1;
      f0 = spec.notes.base * octave * (1 + Gaussian(rng) * spec.notes.detune);
    } else {
      const [lo, hi] = female ? spec.female : spec.male;
      f0 = lo * Math.pow(hi / lo, rng());
    }
    const onset = Range(rng, spec.onset[0], spec.onset[1]);
    const attack = Math.max(0.005, Range(rng, spec.attack[0], spec.attack[1]));
    const endFrac = 1 - spec.dropout * rng();
    const gain = Math.exp(Gaussian(rng) * 0.35);
    const d1f = Range(rng, 0.25, 0.9);
    const d1p = rng() * TAU;
    const d2f = Range(rng, 1.5, 4);
    const d2p = rng() * TAU;
    const vibF = Range(rng, 4.5, 6.8);
    const vibP = rng() * TAU;
    const shF = Range(rng, 3, 9);
    const shP = rng() * TAU;
    let phase = rng();

    const start = Math.min(n, Math.floor(onset * sr));
    const end = Math.max(start, Math.floor(endFrac * n));
    const rel = spec.release_s * sr;
    const atk = attack * sr;

    // babble: this voice's syllables [start s, end s, glide]
    let syl: [number, number, number][] | null = null;
    if (spec.syllables) {
      syl = [];
      let t = onset + Range(rng, 0, spec.syllables.off[1]);
      while (t < spec.duration_s) {
        const len = Range(rng, spec.syllables.on[0], spec.syllables.on[1]);
        syl.push([t, t + len, (rng() * 2 - 1) * spec.syllables.glide]);
        t += len + Range(rng, spec.syllables.off[0], spec.syllables.off[1]);
      }
    }
    // singing: this voice's note timings
    let notes: [number, number, number][] | null = null;
    if (spec.notes) {
      const j = spec.notes.jitter_s;
      notes = spec.notes.list.map((note) => [note.t0 + Gaussian(rng) * j * 0.5 + j * 0.3, note.t1 + Gaussian(rng) * j * 0.5, note.mult]);
    }
    let si = 0;
    let ni = 0;

    // amplitude and pitch at sample i (evaluated once per block)
    let outAmp = 0;
    let outPitch = 1;
    const eval_ = (i: number): void => {
      const t = i / sr;
      const blk = i >> 6;
      let a = ampBlocks[blk] * gain;
      if (i < start + atk) a *= Smoothstep(start, start + atk, i);
      if (end < n && i > end - rel) a *= 1 - Smoothstep(end - rel, end, i);
      a *= 1 + spec.shimmer * Math.sin(TAU * shF * t + shP);
      let p = pitchBlocks[blk];
      if (syl) {
        while (si < syl.length && syl[si][1] < t) si++;
        const s = syl[si];
        if (!s || t < s[0]) a = 0;
        else {
          const u = (t - s[0]) / (s[1] - s[0]);
          a *= Smoothstep(0, 0.12, u) * (1 - Smoothstep(0.7, 1, u));
          p *= 1 + s[2] * (u - 0.3);
        }
      }
      if (notes) {
        // notes are in time order: skip the ones that are over
        while (ni < notes.length && t > notes[ni][1] + 0.06) ni++;
        const note = notes[ni];
        if (note && t >= note[0] - 0.03) {
          a *= Smoothstep(note[0] - 0.03, note[0] + 0.03, t) * (1 - Smoothstep(note[1], note[1] + 0.06, t));
          p *= note[2];
        } else a = 0;
      }
      p *= 1 + spec.spread * (0.65 * Math.sin(TAU * d1f * t + d1p) + 0.35 * Math.sin(TAU * d2f * t + d2p)) + spec.vibrato * Math.sin(TAU * vibF * t + vibP);
      outAmp = a > 0 ? a : 0;
      outPitch = p;
    };

    eval_(start);
    let curAmp = outAmp;
    let curPitch = outPitch;
    for (let b = start; b < end; b += BLOCK) {
      const be = Math.min(end, b + BLOCK);
      eval_(be);
      const inc = (f0 * curPitch) / sr;
      let amp = curAmp;
      const dAmp = (outAmp - curAmp) / (be - b);
      if (amp > 0 || outAmp > 0) {
        for (let i = b; i < be; i++) {
          phase += inc;
          if (phase >= 1) phase -= 1;
          const p = phase * size;
          const k = p | 0;
          src[i] += (table[k] + (table[k + 1] - table[k]) * (p - k)) * amp;
          amp += dAmp;
        }
      } else {
        phase = (phase + inc * (be - b)) % 1;
      }
      curAmp = outAmp;
      curPitch = outPitch;
    }
  }
  return src;
}

function FormantPass(f: Biquad, g: number, src: Float32Array, out: Float32Array, band: Float32Array, b: number, len: number): void {
  for (let i = 0; i < len; i++) band[i] = src[b + i];
  f.Run(band, 0, len);
  for (let i = 0; i < len; i++) out[b + i] += g * band[i];
}

/** voiced ensemble + breath through time-varying formants, plus a broadband wash */
function RenderEnsemble(spec: EnsembleSpec, rng: Rng, sr: number): Float32Array {
  const n = Math.max(1, Math.round(spec.duration_s * sr));
  const ampBlocks = BlockCurve(spec.amp, n, sr);
  const src = RenderVoices(spec, rng, sr, ampBlocks);
  const ampEnv = spec.breath > 0 || spec.wash > 0 ? SampleCurve(ampBlocks, n) : null;

  // breath noise, scaled to the voiced level
  if (spec.breath > 0 && ampEnv) {
    const srcRms = Math.max(1e-6, MaxShortTermRms([src], sr));
    const pink = new PinkNoise(rng);
    const k = 3.2 * srcRms * spec.breath;
    for (let i = 0; i < n; i++) src[i] += pink.Next() * k * ampEnv[i];
  }

  // formants
  const out = new Float32Array(n);
  const bw = spec.bandwidths ?? [150, 200, 300];
  const [g1, g2, g3] = spec.formantGains ?? [1, 0.7, 0.32];
  const f1 = new Biquad();
  const f2 = new Biquad();
  const f3 = new Biquad();
  const band = new Float32Array(BLOCK);
  for (let b = 0; b < n; b += BLOCK) {
    const vw = spec.vowel(b / n, b / sr);
    f1.Bandpass(sr, vw[0], vw[0] / bw[0]);
    f2.Bandpass(sr, vw[1], vw[1] / bw[1]);
    f3.Bandpass(sr, vw[2], vw[2] / bw[2]);
    const len = Math.min(BLOCK, n - b);
    FormantPass(f1, g1, src, out, band, b, len);
    FormantPass(f2, g2, src, out, band, b, len);
    FormantPass(f3, g3, src, out, band, b, len);
  }

  // wash of distant voices: band-limited pink noise following the envelope, at `wash` x the voiced level
  if (spec.wash > 0 && ampEnv) {
    const voicedRms = Math.max(1e-6, MaxShortTermRms([out], sr));
    const wash = new Float32Array(n);
    const pink = new PinkNoise(rng);
    for (let i = 0; i < n; i++) wash[i] = pink.Next() * ampEnv[i];
    const [lo, hi] = spec.washBand ?? [180, 3200];
    new Biquad().Highpass(sr, lo, 0.7).Run(wash);
    new Biquad().Lowpass(sr, hi, 0.7).Run(wash);
    // a little more of the voice band
    const mid = wash.slice();
    new Biquad().Bandpass(sr, 900, 0.8).Run(mid);
    for (let i = 0; i < n; i++) wash[i] += 0.6 * mid[i];
    const washRms = Math.max(1e-6, MaxShortTermRms([wash], sr));
    const k = (spec.wash * voicedRms) / washRms;
    for (let i = 0; i < n; i++) out[i] += k * wash[i];
  }

  const hp = spec.highpass ?? 200;
  const lp = spec.lowpass ?? 4500;
  new Biquad().Highpass(sr, hp, 0.7).Run(out);
  new Biquad().Highpass(sr, hp * 0.75, 0.6).Run(out);
  new Biquad().Lowpass(sr, lp, 0.7).Run(out);
  new Biquad().Lowpass(sr, lp * 1.3, 0.6).Run(out);
  return out;
}

const env = (points: readonly (readonly [number, number])[]): TimeFn => (_tn, t) => Curve(points, t);
const vowelPath = (path: readonly (readonly [number, Vowel])[]) => {
  const scratch: [number, number, number] = [0, 0, 0];
  return (_tn: number, t: number): Vowel => {
    if (t <= path[0][0]) return path[0][1];
    for (let i = 1; i < path.length; i++) {
      if (t <= path[i][0]) {
        const [t0, a] = path[i - 1];
        const [t1, b] = path[i];
        const u = Smoothstep(t0, t1, t);
        scratch[0] = a[0] + (b[0] - a[0]) * u;
        scratch[1] = a[1] + (b[1] - a[1]) * u;
        scratch[2] = a[2] + (b[2] - a[2]) * u;
        return scratch;
      }
    }
    return path[path.length - 1][1];
  };
};

/** goal roar: an explosive "yeaaah" held for a few seconds, decaying into a long tail */
function Roar(rng: Rng, sr: number): Float32Array[] {
  const duration = Range(rng, 6.2, 6.8);
  const hold = Range(rng, 2.4, 3.0);
  const make = (): Float32Array =>
    RenderEnsemble(
      {
        duration_s: duration,
        voices: 30,
        male: [150, 260],
        female: [260, 420],
        femaleShare: 0.25,
        pitch: env([[0, 0.92], [0.18, 1.12], [hold, 1.02], [duration, 0.86]]),
        amp: env([[0, 0], [0.08, 0.85], [0.35, 1], [hold, 0.9], [hold + 1.6, 0.35], [duration, 0]]),
        vowel: vowelPath([[0, VOWELS.e], [0.35, VOWELS.a], [hold + 1, VOWELS.a], [duration, VOWELS.o]]),
        onset: [0, 0.25],
        attack: [0.03, 0.15],
        dropout: 0.55,
        release_s: 0.5,
        spread: 0.06,
        vibrato: 0.012,
        shimmer: 0.25,
        breath: 0.55,
        wash: 1.1,
        bandwidths: [190, 260, 380],
        washBand: [200, 5000],
        lowpass: 6500,
      },
      rng,
      sr,
    );
  return [make(), make()];
}

/** short "hey!" (corners, good tackles, cards for the visitors) */
function Cheer(rng: Rng, sr: number): Float32Array[] {
  const duration = Range(rng, 1.4, 1.8);
  return [
    RenderEnsemble(
      {
        duration_s: duration,
        voices: 24,
        male: [150, 240],
        female: [250, 380],
        femaleShare: 0.25,
        pitch: env([[0, 1], [0.12, 1.12], [0.6, 1.0], [duration, 0.9]]),
        amp: env([[0, 0], [0.06, 1], [0.35, 0.75], [duration, 0]]),
        vowel: vowelPath([[0, VOWELS.e], [0.3, VOWELS.a]]),
        onset: [0, 0.12],
        attack: [0.02, 0.08],
        dropout: 0.5,
        release_s: 0.2,
        spread: 0.05,
        vibrato: 0.01,
        shimmer: 0.2,
        breath: 0.45,
        wash: 0.8,
      },
      rng,
      sr,
    ),
  ];
}

/** the "ooooh" of a near miss: rises with the ball, falls when it is gone */
function Ooh(rng: Rng, sr: number): Float32Array[] {
  const duration = Range(rng, 2.2, 2.7);
  const peak = Range(rng, 0.35, 0.5);
  return [
    RenderEnsemble(
      {
        duration_s: duration,
        voices: 34,
        male: [130, 210],
        female: [220, 340],
        femaleShare: 0.3,
        pitch: env([[0, 0.9], [peak, 1.3], [peak + 0.5, 1.12], [duration, 0.82]]),
        amp: env([[0, 0], [0.12, 0.7], [peak, 1], [peak + 0.6, 0.6], [duration, 0]]),
        vowel: vowelPath([[0, VOWELS.u], [peak, VOWELS.o], [duration, VOWELS.aw]]),
        onset: [0, 0.18],
        attack: [0.05, 0.2],
        dropout: 0.45,
        release_s: 0.3,
        spread: 0.05,
        vibrato: 0.01,
        shimmer: 0.2,
        breath: 0.35,
        wash: 0.4,
      },
      rng,
      sr,
    ),
  ];
}

/** the "awww" of a miss: a falling, deflated groan */
function Groan(rng: Rng, sr: number): Float32Array[] {
  const duration = Range(rng, 1.8, 2.3);
  return [
    RenderEnsemble(
      {
        duration_s: duration,
        voices: 30,
        male: [110, 180],
        female: [200, 300],
        femaleShare: 0.25,
        pitch: env([[0, 1.2], [0.25, 1.15], [duration, 0.72]]),
        amp: env([[0, 0], [0.15, 1], [0.6, 0.7], [duration, 0]]),
        vowel: vowelPath([[0, VOWELS.aw], [0.5, VOWELS.a], [duration, VOWELS.o]]),
        onset: [0, 0.2],
        attack: [0.06, 0.2],
        dropout: 0.5,
        release_s: 0.35,
        spread: 0.05,
        vibrato: 0.008,
        shimmer: 0.18,
        breath: 0.45,
        wash: 0.4,
      },
      rng,
      sr,
    ),
  ];
}

/** booing (fouls and cards against the home side, a poor home performance) */
function Boo(rng: Rng, sr: number): Float32Array[] {
  const duration = Range(rng, 2.6, 3.0);
  return [
    RenderEnsemble(
      {
        duration_s: duration,
        voices: 32,
        male: [95, 150],
        female: [180, 250],
        femaleShare: 0.2,
        pitch: env([[0, 0.98], [0.4, 1.02], [duration, 0.9]]),
        amp: env([[0, 0], [0.35, 0.9], [1.0, 1], [duration - 0.7, 0.85], [duration, 0]]),
        vowel: () => VOWELS.u,
        onset: [0, 0.35],
        attack: [0.1, 0.3],
        dropout: 0.3,
        release_s: 0.4,
        spread: 0.04,
        vibrato: 0.01,
        shimmer: 0.15,
        breath: 0.3,
        wash: 0.45,
        bandwidths: [120, 180, 280],
        formantGains: [1, 0.55, 0.2],
        highpass: 140,
        lowpass: 3500,
      },
      rng,
      sr,
    ),
  ];
}

/** the tension bed: an agitated babble of shouts (looped, its level follows the attack) */
function Tension(rng: Rng, sr: number): Float32Array[] {
  const loop = 8;
  const crossfade = 0.6;
  const duration = loop + crossfade;
  const n = Math.round(duration * sr);
  const out = new Float32Array(n);
  const vowels: Vowel[] = [VOWELS.a, VOWELS.e, VOWELS.o, VOWELS.aw, VOWELS.u, VOWELS.i];
  for (let g = 0; g < 3; g++) {
    // each group shouts its own random vowel sequence
    const path: [number, Vowel][] = [];
    for (let t = 0; t < duration + 1; t += Range(rng, 0.25, 0.6)) path.push([t, vowels[Math.floor(rng() * vowels.length)]]);
    const part = RenderEnsemble(
      {
        duration_s: duration,
        voices: 8,
        male: [120, 230],
        female: [220, 360],
        femaleShare: 0.3,
        pitch: () => 1,
        amp: () => 1,
        vowel: vowelPath(path),
        onset: [0, 0.01],
        attack: [0.01, 0.02],
        dropout: 0,
        release_s: 0.1,
        spread: 0.06,
        vibrato: 0.01,
        shimmer: 0.2,
        breath: 0.4,
        wash: 0.9,
        syllables: { on: [0.12, 0.42], off: [0.05, 0.5], glide: 0.25 },
      },
      rng,
      sr,
    );
    for (let i = 0; i < n; i++) out[i] += part[i];
  }
  return [MakeLoop(out, Math.round(crossfade * sr))];
}

// ----- claps

/** a bank of single claps: resonant noise bursts (the cupped hands) */
function ClapBank(rng: Rng, sr: number, count = 24): Float32Array[] {
  const bank: Float32Array[] = [];
  const len = Math.round(0.045 * sr);
  for (let c = 0; c < count; c++) {
    const clap = new Float32Array(len);
    const tau = Range(rng, 0.004, 0.012) * sr;
    const atk = Math.max(1, Math.round(Range(rng, 0.0004, 0.0015) * sr));
    for (let i = 0; i < len; i++) {
      const e = i < atk ? i / atk : Math.exp(-(i - atk) / tau);
      clap[i] = (rng() * 2 - 1) * e;
    }
    const fc = 700 * Math.pow(2600 / 700, rng());
    new Biquad().Bandpass(sr, fc, Range(rng, 1.2, 2.8)).Run(clap);
    new Biquad().Highpass(sr, 350, 0.7).Run(clap);
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(clap[i]));
    for (let i = 0; i < len; i++) clap[i] /= peak || 1;
    bank.push(clap);
  }
  return bank;
}

function MixInto(dst: Float32Array, src: Float32Array, at: number, gain: number): void {
  const start = Math.max(0, at);
  const end = Math.min(dst.length, at + src.length);
  for (let i = start; i < end; i++) dst[i] += src[i - at] * gain;
}

/** a short "whoo!" from one fan (sprinkled over applause) */
function Whoop(rng: Rng, sr: number): Float32Array {
  const duration = Range(rng, 0.5, 0.9);
  return RenderEnsemble(
    {
      duration_s: duration,
      voices: 2,
      male: [260, 380],
      female: [420, 560],
      femaleShare: 0.4,
      pitch: env([[0, 0.85], [duration * 0.4, 1.15], [duration, 0.8]]),
      amp: env([[0, 0], [0.06, 1], [duration * 0.6, 0.7], [duration, 0]]),
      vowel: vowelPath([[0, VOWELS.u], [duration, VOWELS.o]]),
      onset: [0, 0.02],
      attack: [0.02, 0.05],
      dropout: 0,
      release_s: 0.1,
      spread: 0.02,
      vibrato: 0.02,
      shimmer: 0.1,
      breath: 0.5,
      wash: 0,
    },
    rng,
    sr,
  );
}

/** applause: clappers with their own tempo and loudness, thinning out at the end; stereo */
function Applause(rng: Rng, sr: number): Float32Array[] {
  const duration = Range(rng, 4.8, 5.6);
  const n = Math.round(duration * sr);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const bank = ClapBank(rng, sr);
  const clappers = 170;
  const amp = (t: number) => Curve([[0, 0.3], [0.5, 1], [duration * 0.55, 0.9], [duration, 0.25]], t);
  for (let c = 0; c < clappers; c++) {
    const start = Math.abs(Gaussian(rng)) * 0.35;
    const stop = duration * Range(rng, 0.45, 1);
    const period = 1 / Range(rng, 3.2, 5.8);
    const gain = Math.exp(Gaussian(rng) * 0.5) * 0.5;
    const pan = rng();
    const gl = Math.cos(pan * 0.5 * Math.PI) * gain;
    const gr = Math.sin(pan * 0.5 * Math.PI) * gain;
    for (let t = start; t < stop; t += period * (1 + Gaussian(rng) * 0.05)) {
      const clap = bank[Math.floor(rng() * bank.length)];
      const at = Math.round(t * sr);
      const g = amp(t) * Range(rng, 0.75, 1.15);
      MixInto(left, clap, at, gl * g);
      MixInto(right, clap, at, gr * g);
    }
  }
  // distant clapping merges into noise
  for (const [ch, seed] of [[left, 1], [right, 2]] as const) {
    const wash = new Float32Array(n);
    const pink = new PinkNoise(Mulberry32(Math.floor(rng() * 1e9) + seed));
    for (let i = 0; i < n; i++) wash[i] = pink.Next() * amp(i / sr);
    new Biquad().Bandpass(sr, 1800, 0.6).Run(wash);
    const k = (0.35 * MaxShortTermRms([ch], sr)) / Math.max(1e-6, MaxShortTermRms([wash], sr));
    for (let i = 0; i < n; i++) ch[i] += wash[i] * k;
  }
  // a few whoops
  const whoops = 3 + Math.floor(rng() * 4);
  const level = MaxShortTermRms([left], sr);
  for (let w = 0; w < whoops; w++) {
    const whoop = Whoop(rng, sr);
    const wr = Math.max(1e-6, MaxShortTermRms([whoop], sr));
    const at = Math.round(Range(rng, 0.1, duration * 0.6) * sr);
    const pan = rng();
    const g = (level / wr) * Range(rng, 0.35, 0.6);
    MixInto(left, whoop, at, g * Math.cos(pan * 0.5 * Math.PI));
    MixInto(right, whoop, at, g * Math.sin(pan * 0.5 * Math.PI));
  }
  return [left, right];
}

/** a big stadium bass drum hit (heard from the stands: more skin than sub) */
function DrumHit(rng: Rng, sr: number): Float32Array {
  const len = Math.round(0.45 * sr);
  const out = new Float32Array(len);
  let phase = 0;
  const base = Range(rng, 62, 72);
  const click = new Biquad().Lowpass(sr, 2500, 0.7);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const f = base + 60 * Math.exp(-t / 0.035);
    phase += (2 * Math.PI * f) / sr;
    const body = Math.sin(phase) * Math.exp(-t / 0.15) * (1 - Math.exp(-t / 0.002));
    const skin = Math.sin(phase * 2.3 + 0.5) * Math.exp(-t / 0.07) * 0.6;
    const hit = click.Process((rng() * 2 - 1) * Math.exp(-t / 0.006)) * 0.7;
    out[i] = body + skin + hit;
  }
  new Biquad().Highpass(sr, 50, 0.7).Run(out);
  return out;
}

/** one synchronised clap of a whole stand: many claps with human timing spread */
function StandClap(dst: Float32Array, bank: Float32Array[], rng: Rng, sr: number, at_s: number, people: number, gain: number): void {
  for (let p = 0; p < people; p++) {
    // most are tight, some drag behind
    const late = rng() < 0.15 ? Math.abs(Gaussian(rng)) * 0.035 : 0;
    const t = at_s + Gaussian(rng) * 0.011 + late;
    MixInto(dst, bank[Math.floor(rng() * bank.length)], Math.round(t * sr), gain * Math.exp(Gaussian(rng) * 0.4) * 0.3);
  }
}

/** rhythmic chants of the home end for calm spells and celebrations (three patterns) */
function Chant(rng: Rng, sr: number, variant: number): Float32Array[] {
  const bpm = [118, 104, 122][variant % 3] * Range(rng, 0.97, 1.03);
  const beat = 60 / bpm;
  const bars = 4;
  const duration = bars * 4 * beat + 1.2;
  const n = Math.round(duration * sr);
  const out = new Float32Array(n);
  const bank = ClapBank(rng, sr, 20);
  const drum = DrumHit(rng, sr);
  const end = bars * 4 * beat;
  // fans join in over the first bar and drop out over the last
  const join = (t: number) => Curve([[0, 0.35], [beat * 3, 1], [end - beat * 4, 1], [end, 0.45]], t);

  const claps: number[] = [];
  const drums: number[] = [];
  const shouts: number[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const b0 = bar * 4 * beat;
    if (variant % 3 === 0) {
      // clap clap, clap clap clap
      for (const x of [0, 1, 2, 2.5, 3]) claps.push(b0 + x * beat);
      for (const x of [0, 1, 2, 2.5, 3]) drums.push(b0 + x * beat);
    } else if (variant % 3 === 1) {
      // boom boom boom ... hey!
      for (const x of [0, 1, 2]) {
        drums.push(b0 + x * beat);
        claps.push(b0 + x * beat);
      }
      shouts.push(b0 + 3 * beat);
    } else {
      // drum on the beat, claps on 2 and 4 under a sung tune
      for (const x of [0, 1, 2, 3]) drums.push(b0 + x * beat);
      for (const x of [1, 3]) claps.push(b0 + x * beat);
    }
  }
  for (const t of claps) StandClap(out, bank, rng, sr, t, Math.round(80 * join(t)), join(t));
  const clapLevel = MaxShortTermRms([out], sr);
  const drumGain = clapLevel * 1.3;
  for (const t of drums) MixInto(out, drum, Math.round(t * sr), drumGain * (0.85 + 0.15 * join(t)) * Range(rng, 0.9, 1.05));

  if (shouts.length > 0) {
    for (const t of shouts) {
      const hey = RenderEnsemble(
        {
          duration_s: 0.55,
          voices: 22,
          male: [160, 240],
          female: [260, 360],
          femaleShare: 0.25,
          pitch: env([[0, 1.05], [0.15, 1.12], [0.55, 0.95]]),
          amp: env([[0, 0], [0.04, 1], [0.25, 0.6], [0.55, 0]]),
          vowel: vowelPath([[0, VOWELS.e], [0.2, VOWELS.e], [0.4, VOWELS.i]]),
          onset: [0, 0.04],
          attack: [0.01, 0.04],
          dropout: 0.3,
          release_s: 0.1,
          spread: 0.03,
          vibrato: 0.005,
          shimmer: 0.15,
          breath: 0.5,
          wash: 0.6,
        },
        rng,
        sr,
      );
      const k = (clapLevel * 1.4 * join(t)) / Math.max(1e-6, MaxShortTermRms([hey], sr));
      MixInto(out, hey, Math.round((t - 0.03) * sr), k);
    }
  }

  if (variant % 3 === 2) {
    // a wordless "oh-oh" tune, two bars repeated (scale steps of a major key)
    const step = (s: number) => Math.pow(2, [0, 2, 4, 5, 7, 9, 11, 12][s] / 12);
    const tune = [
      [0, 1.5, 2],
      [1.5, 2, 1],
      [2, 3, 0],
      [3, 4, 1],
      [4, 5.5, 4],
      [5.5, 6, 3],
      [6, 7, 2],
      [7, 8, 1],
    ];
    const list: Note[] = [];
    for (let rep = 0; rep < bars / 2; rep++) {
      for (const [b0, b1, s] of tune) list.push({ t0: (rep * 8 + b0) * beat, t1: (rep * 8 + b1) * beat - 0.06, mult: step(s) });
    }
    const oe = MixVowel(VOWELS.o, VOWELS.e, 0.6);
    const sung = RenderEnsemble(
      {
        duration_s: duration,
        voices: 22,
        male: [0, 0],
        female: [0, 0],
        femaleShare: 0,
        pitch: () => 1,
        amp: (_tn, t) => join(t),
        vowel: (_tn, t) => (Math.floor(t / beat) % 2 === 0 ? VOWELS.o : oe),
        onset: [0, 0.01],
        attack: [0.01, 0.02],
        dropout: 0,
        release_s: 0.2,
        spread: 0.008,
        vibrato: 0.012,
        shimmer: 0.12,
        breath: 0.35,
        wash: 0.35,
        notes: { base: Range(rng, 185, 205), list, jitter_s: 0.03, detune: 0.012 },
      },
      rng,
      sr,
    );
    const k = (clapLevel * 1.6) / Math.max(1e-6, MaxShortTermRms([sung], sr));
    for (let i = 0; i < n; i++) out[i] += sung[i] * k;
  }
  return [out];
}

// ----- whistles

/** whistling and jeering at a decision (many whistlers, glides, trills and wolf whistles) */
function Whistles(rng: Rng, sr: number): Float32Array[] {
  const duration = Range(rng, 2.3, 2.8);
  const n = Math.round(duration * sr);
  const out = new Float32Array(n);
  const table = Sine();
  const whistlers = 22;
  for (let w = 0; w < whistlers; w++) {
    const start = Math.abs(Gaussian(rng)) * 0.35 + (rng() < 0.3 ? Range(rng, 0.3, 0.9) : 0);
    const len = Range(rng, 0.45, 1.5);
    const f = Range(rng, 1700, 3100);
    const type = Math.floor(rng() * 5);
    const gain = Math.exp(Gaussian(rng) * 0.4) * 0.2;
    const vibF = Range(rng, 5, 9);
    const trillF = Range(rng, 13, 19);
    const breath = new Biquad().Bandpass(sr, f, 6);
    const i0 = Math.round(start * sr);
    const i1 = Math.min(n, Math.round((start + len) * sr));
    let phase = rng();
    let mult = 1;
    let e = 0;
    for (let i = i0; i < i1; i++) {
      if (((i - i0) & 15) === 0) {
        // contour and envelope at control rate (every 16 samples)
        const t = (i - i0) / sr;
        const u = t / len;
        switch (type) {
          case 0: // steady with vibrato
            mult = 1 + 0.015 * Math.sin(2 * Math.PI * vibF * t);
            break;
          case 1: // wolf whistle: up, then down
            mult = u < 0.4 ? 0.8 + 0.35 * Smoothstep(0, 0.4, u) : 1.15 - 0.45 * Smoothstep(0.45, 1, u);
            break;
          case 2: // slide down
            mult = 1.15 - 0.4 * u;
            break;
          case 3: // trill
            mult = 1 + 0.05 * Math.sin(2 * Math.PI * trillF * t);
            break;
          default: // two tones
            mult = Math.floor(t / 0.13) % 2 === 0 ? 1 : 1.22;
        }
        e = Smoothstep(0, 0.025, t) * (1 - Smoothstep(len - 0.07, len, t)) * gain;
      }
      phase += (f * mult) / sr;
      if (phase >= 1) phase -= Math.floor(phase);
      out[i] += (TableAt(table, phase) + breath.Process((rng() * 2 - 1) * 0.4)) * e;
    }
  }
  // a low murmur of disapproval underneath
  const murmur = RenderEnsemble(
    {
      duration_s: duration,
      voices: 18,
      male: [100, 160],
      female: [190, 260],
      femaleShare: 0.2,
      pitch: env([[0, 1], [duration, 0.92]]),
      amp: env([[0, 0], [0.3, 1], [duration - 0.5, 0.8], [duration, 0]]),
      vowel: () => VOWELS.u,
      onset: [0, 0.3],
      attack: [0.1, 0.3],
      dropout: 0.4,
      release_s: 0.3,
      spread: 0.04,
      vibrato: 0.01,
      shimmer: 0.15,
      breath: 0.4,
      wash: 0.5,
    },
    rng,
    sr,
  );
  const k = (0.45 * MaxShortTermRms([out], sr)) / Math.max(1e-6, MaxShortTermRms([murmur], sr));
  for (let i = 0; i < n; i++) out[i] += murmur[i] * k;
  return [out];
}

// ----- entry point

/** renders one variant of a crowd sound (deterministic for kind, variant and seed) */
export function RenderCrowdSound(kind: CrowdSoundKind, variant = 0, seed = 1, sampleRate = CROWD_SAMPLE_RATE): RenderedSound {
  const rng = Mulberry32((seed * 7919 + variant * 104729 + kind.length * 1299709 + kind.charCodeAt(0) * 31) >>> 0);
  let channels: Float32Array[];
  switch (kind) {
    case 'roar':
      channels = Roar(rng, sampleRate);
      break;
    case 'cheer':
      channels = Cheer(rng, sampleRate);
      break;
    case 'ooh':
      channels = Ooh(rng, sampleRate);
      break;
    case 'groan':
      channels = Groan(rng, sampleRate);
      break;
    case 'boo':
      channels = Boo(rng, sampleRate);
      break;
    case 'applause':
      channels = Applause(rng, sampleRate);
      break;
    case 'chant':
      channels = Chant(rng, sampleRate, variant);
      break;
    case 'whistles':
      channels = Whistles(rng, sampleRate);
      break;
    case 'tension':
      channels = Tension(rng, sampleRate);
      break;
  }
  const loop = kind === 'tension';
  if (!loop) for (const ch of channels) FadeEdges(ch, sampleRate);
  NormalizeLoudness(channels, sampleRate, KIND_LOUDNESS[kind], 0.95);
  return { kind, sampleRate, channels, loop };
}

