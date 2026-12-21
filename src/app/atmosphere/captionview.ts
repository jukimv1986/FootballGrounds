// On-screen commentary captions (a broadcast-style line under the scoreboard, styled in
// src/ui/commentary.css) and the optional spoken commentary (the browser's speech synthesis).

import '../../ui/commentary.css';
import type { Caption } from './commentator';

export class CaptionView {
  protected root: HTMLElement;
  protected line: HTMLElement | null = null;
  protected until = 0;
  protected outTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(overlayRoot: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'mc-caption';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    this.root.setAttribute('aria-atomic', 'true');
    // under the overlay's panels (pause menu, full time), which paint later in the same layer
    const panels = overlayRoot.querySelector('.mo-panel-host');
    if (panels) overlayRoot.insertBefore(this.root, panels);
    else overlayRoot.appendChild(this.root);
    // the engine's own message line says the same (commentary.css hides it)
    document.body.classList.add('has-commentary');
  }

  /** shows a caption until now + its duration (match time) */
  Show(caption: Caption, now: number): void {
    this.ClearOutTimer();
    this.line?.remove();
    const line = document.createElement('div');
    line.className = `mc-line mc-line--${caption.kind}`;
    if (caption.kind === 'yellow' || caption.kind === 'red') {
      const card = document.createElement('span');
      card.className = 'mc-card';
      card.setAttribute('aria-hidden', 'true');
      line.appendChild(card);
    }
    if (caption.tag) {
      const tag = document.createElement('span');
      tag.className = 'mc-tag';
      tag.textContent = caption.tag;
      line.appendChild(tag);
    }
    const text = document.createElement('span');
    text.className = 'mc-text';
    text.textContent = caption.text;
    line.appendChild(text);
    this.root.appendChild(line);
    this.line = line;
    this.until = now + caption.duration_ms;
  }

  /** every frame: takes the caption down when its time is up */
  Frame(now: number): void {
    if (this.line && !this.line.classList.contains('is-out') && now >= this.until) this.Hide();
  }

  Hide(): void {
    const line = this.line;
    if (!line || line.classList.contains('is-out')) return;
    line.classList.add('is-out');
    this.ClearOutTimer();
    this.outTimer = setTimeout(() => {
      this.outTimer = null;
      if (this.line === line) this.line = null;
      line.remove();
    }, 320);
  }

  /** the text on screen (tests, automation) */
  Text(): string {
    return this.line && !this.line.classList.contains('is-out') ? (this.line.querySelector('.mc-text')?.textContent ?? '') : '';
  }

  protected ClearOutTimer(): void {
    if (this.outTimer) clearTimeout(this.outTimer);
    this.outTimer = null;
  }

  Dispose(): void {
    this.ClearOutTimer();
    this.root.remove();
    this.line = null;
    document.body.classList.remove('has-commentary');
  }
}

/** spoken commentary: reads the big moments with the browser's speech voice (off by default) */
export class Speaker {
  protected synth: SpeechSynthesis | null;
  protected voice: SpeechSynthesisVoice | null = null;
  protected currentPriority = -1;
  protected volume: () => number;
  protected onVoices = (): void => this.PickVoice();

  constructor(volume: () => number) {
    this.volume = volume;
    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    if (this.synth) {
      this.PickVoice();
      this.synth.addEventListener?.('voiceschanged', this.onVoices);
    }
  }

  /** an English voice, British if there is one (local voices first: no network round trip) */
  protected PickVoice(): void {
    const voices = this.synth?.getVoices() ?? [];
    const score = (v: SpeechSynthesisVoice) => (v.lang === 'en-GB' ? 4 : v.lang.startsWith('en') ? 2 : 0) + (v.localService ? 1 : 0);
    let best: SpeechSynthesisVoice | null = null;
    for (const v of voices) if (score(v) >= 2 && (!best || score(v) > score(best))) best = v;
    this.voice = best;
  }

  Say(caption: Caption): void {
    const synth = this.synth;
    if (!synth) return;
    const volume = Math.min(1, Math.max(0, this.volume()));
    if (volume <= 0.01) return;
    if (synth.speaking || synth.pending) {
      // never queue behind a line: a bigger moment interrupts, a lesser one is skipped
      if (caption.priority <= this.currentPriority) return;
      synth.cancel();
    }
    const utterance = new SpeechSynthesisUtterance(caption.speech);
    if (this.voice) {
      utterance.voice = this.voice;
      utterance.lang = this.voice.lang;
    } else utterance.lang = 'en-GB';
    const excited = caption.kind === 'goal' || caption.priority >= 4;
    utterance.rate = excited ? 1.12 : caption.kind === 'summary' ? 1.0 : 1.06;
    utterance.pitch = excited ? 1.12 : 1;
    utterance.volume = volume;
    this.currentPriority = caption.priority;
    utterance.onend = utterance.onerror = () => {
      if (!synth.speaking) this.currentPriority = -1;
    };
    try {
      synth.speak(utterance);
    } catch {
      // speech unavailable
    }
  }

  Cancel(): void {
    try {
      this.synth?.cancel();
    } catch {
      // ignore
    }
    this.currentPriority = -1;
  }

  Dispose(): void {
    this.Cancel();
    this.synth?.removeEventListener?.('voiceschanged', this.onVoices);
  }
}
