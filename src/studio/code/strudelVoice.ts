// SPDX-License-Identifier: AGPL-3.0-or-later
// Міст до звукового рушія Strudel (superdough, AGPL-3.0-or-later, https://strudel.cc).
// Рушій лише грає голоси; планує їх наш StudioEngine на спільному AudioContext.
import { isSynth, sampleBased, type CustomTrack } from './custom';

type SD = typeof import('superdough');
export type VoiceState = 'idle' | 'loading' | 'ready' | 'unavailable';
export type SampleState = 'none' | 'loading' | 'ready' | 'offline';

const SAMPLE_MAP = 'github:tidalcycles/dirt-samples';

class StrudelVoice {
  state: VoiceState = 'idle';
  samples: SampleState = 'none';
  private sd: SD | null = null;
  private out: GainNode | null = null;
  private ctx: AudioContext | null = null;
  private starting: Promise<void> | null = null;
  private loading: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private bpm = 174;

  onChange(fn: () => void): void { this.listeners.add(fn); }
  private emit(): void { for (const f of this.listeners) f(); }
  setBpm(b: number): void { this.bpm = b; }

  /** Ліниво вантажить рушій і прив'язує його до нашого контексту та шини. */
  init(ctx: AudioContext, bus: AudioNode): Promise<void> {
    if (this.starting) return this.starting;
    this.state = 'loading';
    this.emit();
    this.starting = (async () => {
      try {
        const sd = await import('superdough');
        sd.setAudioContext(ctx);
        sd.registerSynthSounds();
        await sd.initAudio();
        // Вихід Strudel — у нашу шину (компресор/майстер), а не напряму в destination.
        const g = sd.getSuperdoughAudioController().output.destinationGain;
        if (g) {
          g.disconnect();
          g.connect(bus);
          this.out = g;
          try { ctx.destination.channelCount = Math.min(2, ctx.destination.maxChannelCount); } catch { /* ігноруємо */ }
        }
        this.sd = sd;
        this.ctx = ctx;
        this.state = 'ready';
      } catch (e) {
        console.warn('Strudel недоступний', e);
        this.state = 'unavailable';
      }
      this.emit();
    })();
    return this.starting;
  }

  /** Семпли тягнемо лише за потреби, один раз за сесію; офлайн — статус `offline`. */
  loadSamples(): Promise<void> {
    if (this.state !== 'ready' || !this.sd) return Promise.resolve();
    if (this.samples === 'ready') return Promise.resolve();
    if (this.loading) return this.loading;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { this.samples = 'offline'; this.emit(); return Promise.resolve(); }
    this.samples = 'loading';
    this.emit();
    this.loading = this.sd.samples(SAMPLE_MAP).then(
      () => { this.samples = 'ready'; },
      () => { this.samples = 'offline'; },
    ).finally(() => { this.loading = null; this.emit(); });
    return this.loading;
  }
  retry(): void { if (this.samples === 'offline') { this.samples = 'none'; void this.loadSamples(); } }

  /** Текст проблеми зі звуком або null. */
  problem(sound: string): string | null {
    if (this.state === 'unavailable') return 'Strudel недоступний';
    if (this.state !== 'ready' || !this.sd) return null;
    if (isSynth(sound) || this.sd.soundMap.get()[sound]) return null;
    if (sampleBased(sound)) {
      if (this.samples === 'offline') return `Потрібна мережа для звуку ${sound}`;
      if (this.samples === 'loading' || this.samples === 'none') return null;
      return `Звук ${sound} не знайдено`;
    }
    return `Звук ${sound} не знайдено`;
  }

  /** Грає крок кастомного треку в абсолютний час `at` (шкала currentTime нашого контексту). */
  play(t: CustomTrack, at: number, dur: number): void {
    const sd = this.sd;
    if (!sd || this.state !== 'ready' || !this.ctx || this.problem(t.sound)) return;
    const cps = this.bpm / 60 / 4;
    const value: Record<string, unknown> = { s: t.sound, gain: t.gain, ...(t.variant ? { n: t.variant } : {}) };
    try {
      void sd.superdough(value, Math.max(at, this.ctx.currentTime), Math.max(0.03, dur * 0.9), cps).catch(() => { /* звук не зіграв */ });
    } catch { /* ігноруємо */ }
  }

  /** Швидко гасить усі заплановані голоси (стоп). */
  silenceAll(): void {
    const g = this.out;
    const ctx = this.ctx;
    if (!g || !ctx) return;
    try {
      const now = ctx.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0, now + 0.01);
      g.gain.setValueAtTime(1, now + 0.15);
    } catch { /* ігноруємо */ }
  }
}

export const voice = new StrudelVoice();
