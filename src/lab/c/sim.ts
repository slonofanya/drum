/** Demo: синтетичний барабанщик. Подає удари в той самий інтерфейс, що й детектор. */
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

export class SimDrummer {
  constructor(private ctx: AudioContext, private emit: (t: number) => void) {}
  private timers = new Set<number>();
  private drift = 0;

  /** Викликати для кожної долі з Clock.onBeat; вісімка «і» — через півдолі. */
  onBeat(_beat: number, time: number, spb: number): void {
    this.drift = this.drift * 0.9 + gauss() * 3;
    this.play(time, -2 + this.drift, 14);
    this.play(time + spb / 2, 12 + this.drift, 18);
    if (Math.random() < 0.06) this.play(time + spb * (0.25 + Math.random() * 0.2), 0, 8, 1);
  }
  private play(t: number, mu: number, sigma: number, p = 0.9): void {
    if (Math.random() > p) return;
    const at = t + (mu + gauss() * sigma) / 1000;
    const id = window.setTimeout(() => { this.timers.delete(id); this.emit(at); }, Math.max(0, (at - this.ctx.currentTime) * 1000));
    this.timers.add(id);
  }
  stop(): void { for (const id of this.timers) clearTimeout(id); this.timers.clear(); }
}
