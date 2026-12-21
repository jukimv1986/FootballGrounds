// Small DSP toolkit for the procedural crowd (crowdsounds.ts): seeded random numbers, noise, RBJ
// biquads, band-limited wavetables, vowel formants and loudness helpers. Pure functions on
// Float32Arrays, so every crowd sound can be rendered (and tested) without Web Audio.

export type Rng = () => number;

/** small, fast seeded PRNG (0 <= x < 1) */
export function Mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** uniform in [lo, hi) */
export function Range(rng: Rng, lo: number, hi: number): number {
  return lo + (hi - lo) * rng();
}

/** standard normal (Box-Muller) */
export function Gaussian(rng: Rng): number {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

export function Clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function Lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 0 .. 1 with zero slope at both ends */
export function Smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** piecewise linear curve through [x, y] points (x ascending), constant outside */
export function Curve(points: readonly (readonly [number, number])[], x: number): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i - 1];
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}

// ----- filters

/** RBJ cookbook biquad (transposed direct form II) */
export class Biquad {
  protected b0 = 1;
  protected b1 = 0;
  protected b2 = 0;
  protected a1 = 0;
  protected a2 = 0;
  protected z1 = 0;
  protected z2 = 0;

  protected Set(b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): this {
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    return this;
  }

  protected static W(sampleRate: number, freq: number): number {
    return (2 * Math.PI * Clamp(freq, 10, sampleRate * 0.49)) / sampleRate;
  }

  /** band pass, 0 dB peak gain */
  Bandpass(sampleRate: number, freq: number, q: number): this {
    const w = Biquad.W(sampleRate, freq);
    const alpha = Math.sin(w) / (2 * q);
    return this.Set(alpha, 0, -alpha, 1 + alpha, -2 * Math.cos(w), 1 - alpha);
  }

  Lowpass(sampleRate: number, freq: number, q = Math.SQRT1_2): this {
    const w = Biquad.W(sampleRate, freq);
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    return this.Set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }

  Highpass(sampleRate: number, freq: number, q = Math.SQRT1_2): this {
    const w = Biquad.W(sampleRate, freq);
    const alpha = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    return this.Set((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + alpha, -2 * c, 1 - alpha);
  }

  Process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  /** filters buf[from, to) in place */
  Run(buf: Float32Array, from = 0, to = buf.length): void {
    let z1 = this.z1;
    let z2 = this.z2;
    const { b0, b1, b2, a1, a2 } = this;
    for (let i = from; i < to; i++) {
      const x = buf[i];
      const y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
      buf[i] = y;
    }
    this.z1 = z1;
    this.z2 = z2;
  }
}

/** pink-ish noise (Paul Kellet's economy filter over white noise) */
export class PinkNoise {
  protected b0 = 0;
  protected b1 = 0;
  protected b2 = 0;

  constructor(protected rng: Rng) {}

  Next(): number {
    const white = this.rng() * 2 - 1;
    this.b0 = 0.99765 * this.b0 + white * 0.099046;
    this.b1 = 0.963 * this.b1 + white * 0.2965164;
    this.b2 = 0.57 * this.b2 + white * 1.0526913;
    return (this.b0 + this.b1 + this.b2 + white * 0.1848) * 0.25;
  }
}

/** a new buffer of white (-1 .. 1) noise */
export function WhiteNoise(rng: Rng, length: number): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = rng() * 2 - 1;
  return out;
}

export function PinkNoiseBuffer(rng: Rng, length: number): Float32Array {
  const pink = new PinkNoise(rng);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = pink.Next();
  return out;
}

// ----- wavetables

export const TABLE_SIZE = 2048;

/**
 * One cycle of a band-limited glottal-ish pulse: harmonics falling off with 1/k^tilt. Up to 24
 * harmonics, so voices up to ~450 Hz stay below the 12 kHz Nyquist of the 24 kHz render rate.
 */
export function GlottalTable(harmonics = 24, tilt = 1.1): Float32Array {
  const table = new Float32Array(TABLE_SIZE + 1);
  let peak = 0;
  for (let i = 0; i < TABLE_SIZE; i++) {
    const x = i / TABLE_SIZE;
    let v = 0;
    for (let k = 1; k <= harmonics; k++) v += Math.sin(2 * Math.PI * k * x - k * 0.4) / Math.pow(k, tilt);
    table[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  for (let i = 0; i < TABLE_SIZE; i++) table[i] /= peak;
  table[TABLE_SIZE] = table[0];
  return table;
}

export function SineTable(): Float32Array {
  const table = new Float32Array(TABLE_SIZE + 1);
  for (let i = 0; i <= TABLE_SIZE; i++) table[i] = Math.sin((2 * Math.PI * i) / TABLE_SIZE);
  return table;
}

/** linear interpolated lookup, phase in [0, 1) */
export function TableAt(table: Float32Array, phase: number): number {
  const p = phase * TABLE_SIZE;
  const i = p | 0;
  return table[i] + (table[i + 1] - table[i]) * (p - i);
}

// ----- vowels

/** first three formant frequencies (Hz) of a vowel, as shouted by a mixed crowd */
export type Vowel = readonly [number, number, number];

export const VOWELS = {
  /** "aah" */
  a: [760, 1200, 2550],
  /** "yeah" / "hey" */
  e: [620, 1780, 2500],
  /** "eee" */
  i: [330, 2200, 2900],
  /** "oh" */
  o: [500, 860, 2600],
  /** "ooh" */
  u: [340, 820, 2350],
  /** "aw" */
  aw: [600, 950, 2500],
} as const satisfies Record<string, Vowel>;

export function MixVowel(a: Vowel, b: Vowel, t: number): [number, number, number] {
  return [Lerp(a[0], b[0], t), Lerp(a[1], b[1], t), Lerp(a[2], b[2], t)];
}

// ----- loudness

export function Peak(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  return peak;
}

/** loudest RMS over a sliding window (the level of the "body" of a sound, ignoring its tail) */
export function MaxShortTermRms(channels: readonly Float32Array[], sampleRate: number, window_s = 0.3): number {
  const n = channels[0].length;
  const win = Math.max(1, Math.min(n, Math.round(window_s * sampleRate)));
  // running sum of squares over a sliding window
  let sum = 0;
  let best = 0;
  if (channels.length === 1) {
    const ch = channels[0];
    for (let i = 0; i < n; i++) {
      sum += ch[i] * ch[i];
      if (i >= win) sum -= ch[i - win] * ch[i - win];
      if (i >= win - 1 && sum > best) best = sum;
    }
    return Math.sqrt(Math.max(0, best) / win);
  }
  for (let i = 0; i < n; i++) {
    for (const ch of channels) sum += ch[i] * ch[i];
    if (i >= win) for (const ch of channels) sum -= ch[i - win] * ch[i - win];
    if (i >= win - 1 && sum > best) best = sum;
  }
  return Math.sqrt(Math.max(0, best) / (win * channels.length));
}

/** RMS over the whole buffer */
export function Rms(channels: readonly Float32Array[]): number {
  let sum = 0;
  let n = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
    n += ch.length;
  }
  return n > 0 ? Math.sqrt(sum / n) : 0;
}

/**
 * Scales the channels so their loudest 300 ms reach targetRms, without letting any sample exceed
 * maxPeak (a gentle soft knee rounds off the few samples above 90 % of it). Returns the gain used.
 */
export function NormalizeLoudness(channels: Float32Array[], sampleRate: number, targetRms: number, maxPeak = 0.95): number {
  const rms = MaxShortTermRms(channels, sampleRate);
  const peak = Peak(channels);
  if (rms <= 1e-9 || peak <= 1e-9) return 1;
  let gain = targetRms / rms;
  // allow up to 2 dB of soft-knee squashing before lowering the whole sound
  if (peak * gain > maxPeak * 1.25) gain = (maxPeak * 1.25) / peak;
  const knee = maxPeak * 0.9;
  const room = maxPeak - knee;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      let v = ch[i] * gain;
      const a = Math.abs(v);
      if (a > knee) v = Math.sign(v) * (knee + room * Math.tanh((a - knee) / room));
      ch[i] = v;
    }
  }
  return gain;
}

/** fades the first / last samples (no clicks at buffer edges) */
export function FadeEdges(ch: Float32Array, sampleRate: number, in_s = 0.005, out_s = 0.05): void {
  const fin = Math.min(ch.length, Math.round(in_s * sampleRate));
  const fout = Math.min(ch.length, Math.round(out_s * sampleRate));
  for (let i = 0; i < fin; i++) ch[i] *= i / fin;
  for (let i = 0; i < fout; i++) ch[ch.length - 1 - i] *= i / fout;
}

/**
 * Makes a seamless loop: the buffer is rendered `crossfade` samples longer than the loop, and its
 * tail is blended (equal power) into its start. Returns the loop (length - crossfade samples).
 */
export function MakeLoop(ch: Float32Array, crossfade: number): Float32Array {
  const n = ch.length - crossfade;
  const out = ch.slice(0, n);
  for (let i = 0; i < crossfade; i++) {
    const t = i / crossfade;
    out[i] = ch[n + i] * Math.cos(t * 0.5 * Math.PI) + ch[i] * Math.sin(t * 0.5 * Math.PI);
  }
  return out;
}
