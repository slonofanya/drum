/** Lookahead-планувальник на Web Audio: таймінг від AudioContext.currentTime, а не від setTimeout. */
import { TRACKS, clampBpm, type Pattern, type TrackId } from './pattern';
import { noiseBuffer, play } from './voices';

const LOOKAHEAD = 0.1;
const TICK_MS = 25;

export const audioSupported = typeof window !== 'undefined' && !!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);

export class DrumEngine {
  onStep: ((step: number, time: number) => void) | null = null;
  running = false;
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private buf: AudioBuffer | null = null;
  private timer: number | undefined;
  private next = 0;
  private idx = 0;
  private bpm = 100;
  private pattern: Pattern;
  muted = new Set<TrackId>();
  solo = new Set<TrackId>();

  constructor(pattern: Pattern) { this.pattern = pattern; }

  setPattern(p: Pattern): void {
    this.pattern = p;
    if (this.idx >= p.steps * p.bars) this.idx = 0;
  }
  setBpm(n: number): void { this.bpm = clampBpm(n); }

  audible(t: TrackId): boolean {
    return this.solo.size ? this.solo.has(t) : !this.muted.has(t);
  }

  async start(): Promise<void> {
    if (this.running || !audioSupported) return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx) {
      this.ctx = new Ctor();
      const comp = this.ctx.createDynamicsCompressor();
      const master = this.ctx.createGain();
      master.gain.value = 0.8;
      comp.connect(master).connect(this.ctx.destination);
      this.out = comp;
      this.buf = noiseBuffer(this.ctx);
    }
    await this.ctx.resume();
    this.running = true;
    this.idx = 0;
    this.next = this.ctx.currentTime + 0.06;
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  stop(): void {
    this.running = false;
    window.clearInterval(this.timer);
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.running) return;
    const total = this.pattern.steps * this.pattern.bars;
    while (this.next < ctx.currentTime + LOOKAHEAD) {
      for (const t of TRACKS) {
        if (this.pattern.tracks[t][this.idx] && this.audible(t)) play(ctx, this.out!, this.buf!, t, this.next);
      }
      this.onStep?.(this.idx, this.next);
      this.next += 60 / this.bpm / (this.pattern.steps / 4);
      this.idx = (this.idx + 1) % total;
    }
  }

  now(): number { return this.ctx?.currentTime ?? 0; }

  dispose(): void { this.stop(); void this.ctx?.close(); this.ctx = null; }
}
