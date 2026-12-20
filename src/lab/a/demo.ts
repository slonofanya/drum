// Синтетичний барабанщик: гаус-джитер, зсув (rush/drag), ~8 % пропусків, ~4 % зайвих ударів.
export const DEMO_LATENCY = 0.028; // імітована затримка введення, с

export function gauss(): number {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export class Demo {
  private q: number[] = [];
  constructor(public sigmaMs: number, public biasMs: number) {}
  addTarget(t: number): void {
    if (Math.random() > 0.08) this.q.push(t + (this.biasMs + gauss() * this.sigmaMs) / 1000 + DEMO_LATENCY);
    if (Math.random() < 0.04) this.q.push(t + 0.12 + Math.random() * 0.15 + DEMO_LATENCY);
  }
  /** Удари, що «надійшли» до моменту now (сирий час, з урахуванням затримки). */
  flush(now: number): number[] {
    const out = this.q.filter((x) => x <= now).sort((a, b) => a - b);
    this.q = this.q.filter((x) => x > now);
    return out;
  }
}
