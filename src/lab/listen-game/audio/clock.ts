/** Метроном і (необов'язковий) бекінг на нашому Web Audio; планування з випередженням від AudioContext.currentTime. */
export interface ClickEvent { t: number; accent: boolean }

const AHEAD = 0.2;
const TICK_MS = 25;

export class Clock {
  /** Заплановані власні звуки (для придушення ехо). */
  private own: number[] = [];
  private timer = 0;
  private noise: AudioBuffer | null = null;
  private queue: { t: number; fn: (t: number) => void }[] = [];

  constructor(public ctx: AudioContext) {}

  /** Додає подію: fn(t) викликається за ~200 мс до t для планування звуку. */
  at(t: number, fn: (t: number) => void): void { this.queue.push({ t, fn }); }

  start(): void {
    this.stop();
    const pump = (): void => {
      const lim = this.ctx.currentTime + AHEAD;
      const rest: typeof this.queue = [];
      for (const q of this.queue) { if (q.t <= lim) q.fn(q.t); else rest.push(q); }
      this.queue = rest;
      const old = this.ctx.currentTime - 2;
      while (this.own.length && this.own[0] < old) this.own.shift();
    };
    this.timer = window.setInterval(pump, TICK_MS);
    pump();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = 0; this.queue = []; }

  /** Чи був наш власний звук у вікні [t-before, t+after]. */
  ownNear(t: number, before: number, after: number): boolean {
    return this.own.some((o) => t >= o - before && t <= o + after);
  }

  click(t: number, accent: boolean): void {
    this.own.push(t);
    const c = this.ctx;
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = accent ? 1760 : 1175;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.32, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + 0.05);
  }

  private noiseBuf(): AudioBuffer {
    if (!this.noise) {
      const n = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.3, this.ctx.sampleRate);
      const d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = n;
    }
    return this.noise;
  }

  /** Простий синтез-бекінг: кік / снейр / хет. */
  backing(lane: 'kick' | 'snare' | 'hat', t: number, vel = 1): void {
    this.own.push(t);
    const c = this.ctx;
    const g = c.createGain();
    g.connect(c.destination);
    if (lane === 'kick') {
      const o = c.createOscillator();
      o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      g.gain.setValueAtTime(0.6 * vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g); o.start(t); o.stop(t + 0.22);
    } else {
      const s = c.createBufferSource();
      s.buffer = this.noiseBuf();
      const f = c.createBiquadFilter();
      f.type = lane === 'hat' ? 'highpass' : 'bandpass';
      f.frequency.value = lane === 'hat' ? 7000 : 1800;
      const len = lane === 'hat' ? 0.05 : 0.14;
      g.gain.setValueAtTime((lane === 'hat' ? 0.25 : 0.45) * vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      s.connect(f).connect(g); s.start(t); s.stop(t + len + 0.02);
    }
  }
}
