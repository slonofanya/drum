import { clampBpm } from './validate';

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

export class Metronome {
  bpm = 80;
  running = false;
  onBeat: (() => void) | null = null;
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private next = 0;

  setBpm(n: number): number {
    this.bpm = clampBpm(n);
    return this.bpm;
  }

  async start(): Promise<void> {
    if (!AC || this.running) return;
    this.ctx ??= new AC();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.running = true;
    this.next = this.ctx.currentTime + 0.05;
    this.timer = window.setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.next < ctx.currentTime + 0.12) {
      this.click(this.next);
      const delay = Math.max(0, (this.next - ctx.currentTime) * 1000);
      window.setTimeout(() => this.running && this.onBeat?.(), delay);
      this.next += 60 / this.bpm; // новий BPM діє з наступного удару
    }
  }

  private click(t: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 1000;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.6, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.06);
  }
}
