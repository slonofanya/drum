import { clampBpm, defaultMetro, sanitizeMetro, type Level, type MetroSettings } from './validate';

type Ctor = typeof AudioContext;
const AC: Ctor | undefined =
  window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;

export const metronomeSupported = !!AC;

/** Tap-tempo: серія з останніх 4 тапів; пауза > 2 с починає нову серію. */
export function tapTempo(times: number[], now: number): { times: number[]; bpm: number | null } {
  const last = times[times.length - 1];
  if (last === undefined || now - last > 2000) return { times: [now], bpm: null };
  const t = [...times, now].slice(-4);
  const avg = (t[t.length - 1] - t[0]) / (t.length - 1);
  if (!(avg > 0)) return { times: t, bpm: null };
  return { times: t, bpm: clampBpm(Math.round(60000 / avg)) };
}

export interface BeatInfo { beat: number; sub: number; silent: boolean; level: Level }

const LEVEL_GAIN = [0, 0.35, 0.65, 1];

export class Metronome {
  bpm = 80;
  running = false;
  onBeat: ((b: BeatInfo) => void) | null = null;
  /** Тренажер змінив темп. */
  onTempo: ((bpm: number) => void) | null = null;
  private cfg: MetroSettings = defaultMetro();
  private pending: MetroSettings | null = null;
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private timer: number | null = null;
  private timeouts = new Set<number>();
  private next = 0;
  private beat = 0;
  private sub = 0;
  private bar = 0;

  get settings(): MetroSettings { return this.cfg; }

  setBpm(n: number): number {
    this.bpm = clampBpm(n);
    return this.bpm;
  }

  /** Під час відтворення нові налаштування діють з наступного такту. */
  configure(s: MetroSettings): void {
    const clean = sanitizeMetro(s);
    if (this.running) this.pending = clean; else this.cfg = clean;
  }

  async start(): Promise<void> {
    if (!AC || this.running) return;
    this.ctx ??= new AC();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this.pending) { this.cfg = this.pending; this.pending = null; }
    this.running = true;
    this.beat = 0; this.sub = 0; this.bar = 0;
    this.next = this.ctx.currentTime + 0.05;
    this.timer = window.setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    for (const t of this.timeouts) window.clearTimeout(t);
    this.timeouts.clear();
    if (this.pending) { this.cfg = this.pending; this.pending = null; }
  }

  private silentBar(): boolean {
    const t = this.cfg.trainer;
    return t.silentOn && this.bar % (t.play + t.mute) >= t.play;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.next < ctx.currentTime + 0.12) {
      if (this.beat === 0 && this.sub === 0) {
        if (this.pending) { this.cfg = this.pending; this.pending = null; }
        const t = this.cfg.trainer;
        if (this.bar > 0 && t.speedOn && this.bar % t.every === 0 && this.bpm < t.target) {
          this.bpm = Math.min(clampBpm(t.target), this.bpm + t.step);
          this.onTempo?.(this.bpm);
        }
      }
      const c = this.cfg;
      const silent = this.silentBar();
      const level = (c.accents[this.beat] ?? 2) as Level;
      const main = this.sub === 0;
      const g = main ? LEVEL_GAIN[level] * c.volume : LEVEL_GAIN[1] * c.subVolume * c.volume;
      if (!silent && g > 0) this.tick(this.next, main, level, g);
      const info: BeatInfo = { beat: this.beat, sub: this.sub, silent, level };
      const delay = Math.max(0, (this.next - ctx.currentTime) * 1000);
      const id = window.setTimeout(() => { this.timeouts.delete(id); if (this.running) this.onBeat?.(info); }, delay);
      this.timeouts.add(id);

      this.next += 60 / this.bpm / c.sub; // новий BPM діє з наступного тіку
      if (++this.sub >= c.sub) {
        this.sub = 0;
        if (++this.beat >= c.beats) { this.beat = 0; this.bar++; }
      }
    }
  }

  private tick(t: number, main: boolean, level: Level, vol: number): void {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    const hi = main && level === 3;
    const tb = this.cfg.timbre;
    let src: AudioScheduledSourceNode;
    let dur = 0.05;
    if (tb === 'hat') {
      this.noise ??= (() => {
        const b = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        return b;
      })();
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = hi ? 6000 : 8000;
      n.connect(f).connect(gain);
      src = n;
      dur = hi ? 0.09 : 0.05;
    } else {
      const osc = ctx.createOscillator();
      osc.type = tb === 'click' ? 'sine' : tb === 'wood' ? 'triangle' : 'sawtooth';
      const base = tb === 'click' ? 1000 : tb === 'wood' ? 700 : 330;
      osc.frequency.value = base * (hi ? 1.5 : main ? 1 : 0.75);
      osc.connect(gain);
      src = osc;
      dur = tb === 'horn' ? 0.12 : 0.05;
    }
    const peak = Math.max(0.0002, vol * (tb === 'horn' ? 0.35 : 0.6));
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.onended = () => gain.disconnect();
    src.start(t);
    src.stop(t + dur + 0.01);
  }
}
