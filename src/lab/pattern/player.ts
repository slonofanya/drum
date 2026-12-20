// Власний lookahead-планувальник Web Audio (незалежний від StudioEngine).
import type { Tracks, TrackId } from '../../studio/presets';

export interface PlayerCfg {
  ctx: AudioContext; bpm: number; tracks: Tracks; bars: number;
  backing: TrackId[];            // доріжки, що звучать як бекінг (без доріжки гравця)
  onEnd: () => void;
}

export const STEPS = 16;
export const stepDur = (bpm: number): number => 60 / bpm / 4;

export class Player {
  readonly own: number[] = [];   // часи власних подій (для маскування в режимі без навушників)
  readonly t0: number;           // час початку відліку
  private step = 0;
  private timer = 0;
  private noise: AudioBuffer;
  private ended = false;
  constructor(private c: PlayerCfg) {
    this.t0 = c.ctx.currentTime + 0.25;
    const n = c.ctx.sampleRate;
    this.noise = c.ctx.createBuffer(1, n, n);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  get dur(): number { return stepDur(this.c.bpm); }
  /** Початок першого оцінюваного такту. */
  get tStart(): number { return this.t0 + STEPS * this.dur; }
  get tEnd(): number { return this.tStart + this.c.bars * STEPS * this.dur; }
  start(): void {
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 25);
  }
  stop(): void { window.clearInterval(this.timer); this.ended = true; }
  private tick(): void {
    if (this.ended) return;
    const total = STEPS * (1 + this.c.bars);
    while (this.step < total && this.t0 + this.step * this.dur < this.c.ctx.currentTime + 0.15) {
      this.schedule(this.step, this.t0 + this.step * this.dur);
      this.step++;
    }
    if (this.step >= total) { this.stop(); window.setTimeout(() => this.c.onEnd(), 0); }
  }
  private schedule(g: number, t: number): void {
    const s = g % STEPS, countIn = g < STEPS;
    if (s % 4 === 0) this.click(t, s === 0);
    if (countIn) return;
    for (const id of this.c.backing) if (this.c.tracks[id][s]) { this.voice(id, t); this.own.push(t); }
  }
  private out(): GainNode { const g = this.c.ctx.createGain(); g.connect(this.c.ctx.destination); return g; }
  click(t: number, accent: boolean): void {
    const o = this.c.ctx.createOscillator(), g = this.out();
    o.frequency.value = accent ? 2000 : 1400;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(g); o.start(t); o.stop(t + 0.05);
    this.own.push(t);
  }
  private nz(t: number, dur: number, type: BiquadFilterType, freq: number, gain: number): void {
    const s = this.c.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.c.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = this.out();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); s.start(t, Math.random() * 0.5, dur + 0.02);
  }
  voice(id: TrackId, t: number): void {
    const ctx = this.c.ctx;
    if (id === 'kick') {
      const o = ctx.createOscillator(), g = this.out();
      o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      g.gain.setValueAtTime(0.8, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g); o.start(t); o.stop(t + 0.3);
    } else if (id === 'snare' || id === 'ghost') {
      const v = id === 'ghost' ? 0.35 : 1;
      this.nz(t, 0.16, 'bandpass', 1800, 0.5 * v);
      const o = ctx.createOscillator(), g = this.out();
      o.type = 'triangle'; o.frequency.value = 190;
      g.gain.setValueAtTime(0.3 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g); o.start(t); o.stop(t + 0.12);
    } else if (id === 'hat') this.nz(t, 0.05, 'highpass', 7000, 0.25);
    else this.nz(t, 0.35, 'highpass', 5000, 0.18);
  }
}
