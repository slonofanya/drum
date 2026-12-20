/** Метроном з lookahead-планувальником на AudioContext (спільна часова шкала з мікрофоном). */
export class Clock {
  bpm = 90;
  t0 = 0;
  clicks: number[] = [];
  private next = 0;
  private beat = 0;
  private timer: number | null = null;
  onBeat: ((beat: number, time: number) => void) | null = null;
  constructor(private ctx: AudioContext) {}

  get running(): boolean { return this.timer !== null; }
  get spb(): number { return 60 / this.bpm; }

  start(bpm: number, silentAccent = false): void {
    this.stop();
    this.bpm = Math.min(190, Math.max(60, bpm));
    this.t0 = this.ctx.currentTime + 0.2;
    this.next = this.t0; this.beat = 0; this.clicks = [];
    this.silentAccent = silentAccent;
    this.pump();
    this.timer = window.setInterval(() => this.pump(), 25);
  }
  private silentAccent = false;

  stop(): void { if (this.timer !== null) { clearInterval(this.timer); this.timer = null; } }

  private pump(): void {
    while (this.next < this.ctx.currentTime + 0.1) {
      this.click(this.next, this.beat % 4 === 0 && !this.silentAccent);
      this.clicks.push(this.next);
      if (this.clicks.length > 400) this.clicks.shift();
      this.onBeat?.(this.beat, this.next);
      this.beat++; this.next += this.spb;
    }
  }
  private click(t: number, accent: boolean): void {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = accent ? 1600 : 1000; o.type = 'square';
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + 0.06);
  }
}
