// Власний метроном на Web Audio: lookahead-планувальник, відлік 1 такт, режими, зміна темпу з наступного такту.
import { playClick } from './audio';

export type Mode = 'quarter' | 'eighth' | 'backbeat';
export const MODE_LABEL: Record<Mode, string> = { quarter: 'Чверті', eighth: 'Восьмі', backbeat: 'Бекбіт (2 і 4)' };

export class Metronome {
  onClick: ((t: number) => void) | null = null;
  onTarget: ((t: number, bar: number) => void) | null = null;
  onBeat: ((t: number, beat: number, countIn: boolean) => void) | null = null;
  bpmMin: number; bpmMax: number;
  endTime = Infinity;
  private n = 0; private next = 0; private pending: number | null = null; private timer = 0; private done = false;
  constructor(private ctx: AudioContext, private o: { bpm: number; mode: Mode; maxBars: number; speaker: boolean }) {
    this.bpm = o.bpm; this.bpmMin = o.bpm; this.bpmMax = o.bpm;
  }
  bpm: number;
  start(): void {
    this.next = this.ctx.currentTime + 0.4;
    this.timer = window.setInterval(() => this.tick(), 25);
    this.tick();
  }
  stop(): void { clearInterval(this.timer); }
  setBpm(b: number): void { this.pending = Math.max(60, Math.min(190, b)); }
  private tick(): void {
    while (!this.done && this.next < this.ctx.currentTime + 0.15) {
      const n = this.n, t = this.next, inBar = n % 4;
      if (n >= 4 + 4 * this.o.maxBars && this.o.maxBars > 0) { this.done = true; this.endTime = t; break; }
      if (inBar === 0 && this.pending !== null) { this.bpm = this.pending; this.pending = null; }
      const spb = 60 / this.bpm, countIn = n < 4, bar = Math.floor((n - 4) / 4);
      if (!countIn) { this.bpmMin = Math.min(this.bpmMin, this.bpm); this.bpmMax = Math.max(this.bpmMax, this.bpm); }
      const vol = this.o.speaker ? 0.12 : 0.4;
      playClick(this.ctx, t, { accent: inBar === 0, vol });
      this.onClick?.(t); this.onBeat?.(t, inBar, countIn);
      if (this.o.mode === 'eighth') { playClick(this.ctx, t + spb / 2, { vol: vol * 0.6, freq: 1000 }); this.onClick?.(t + spb / 2); }
      if (!countIn) {
        const m = this.o.mode;
        if (m === 'quarter') this.onTarget?.(t, bar);
        else if (m === 'eighth') { this.onTarget?.(t, bar); this.onTarget?.(t + spb / 2, bar); }
        else if (inBar === 1 || inBar === 3) this.onTarget?.(t, bar);
      }
      this.next += spb; this.n++;
    }
  }
}
