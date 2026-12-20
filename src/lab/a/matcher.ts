// Чиста логіка зіставлення ударів із цілями та статистика. Час — секунди AudioContext.
export interface Target { t: number; bar: number; state: 'open' | 'hit' | 'mistimed' | 'missed'; dev?: number; dt?: number }
export interface HitEvent { kind: 'hit' | 'mistimed' | 'extra'; dev: number }
export interface Rolling { n: number; mean8: number | null; std16: number | null; accuracy: number }
export interface Summary {
  expected: number; hits: number; mistimed: number; missed: number; extra: number;
  hitPct: number; mean: number | null; std: number | null; tendency: string; devs: number[];
}
export const OUTER = 0.1;       // зовнішнє вікно, с
export const DEADZONE = 0.03;   // ігнор після власного кліку, с

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const std = (a: number[]) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

export function tendencyOf(m: number | null): string {
  if (m === null) return 'замало даних';
  return m < -8 ? 'поспішаєте (rush)' : m > 8 ? 'відстаєте (drag)' : 'рівно';
}

export class Matcher {
  targets: Target[] = [];
  clicks: number[] = [];
  extra = 0;
  private nextBar = 0;
  constructor(public tol: number, public offset: number, public deadzone: boolean) {}

  addTarget(t: number, bar: number): void { this.targets.push({ t, bar, state: 'open' }); }
  addClick(t: number): void { this.clicks.push(t); }

  /** Повертає null, якщо детекцію проігноровано (мертва зона після кліку). */
  onDetection(raw: number): HitEvent | null {
    const t = raw - this.offset;
    if (this.deadzone) for (let i = this.clicks.length - 1; i >= 0 && i > this.clicks.length - 12; i--) {
      const c = this.clicks[i]; if (t >= c && t < c + DEADZONE) return null;
    }
    let bestOpen: Target | null = null, bestAny: Target | null = null;
    for (const g of this.targets) {
      const d = Math.abs(t - g.t);
      if (!bestAny || d < Math.abs(t - bestAny.t)) bestAny = g;
      if (g.state === 'open' && d <= OUTER && (!bestOpen || d < Math.abs(t - bestOpen.t))) bestOpen = g;
    }
    const nearDev = bestAny ? Math.max(-100, Math.min(100, (t - bestAny.t) * 1000)) : 0;
    let tg = bestOpen;
    if (!tg && bestAny && bestAny.state !== 'open' && bestAny.state !== 'missed' && Math.abs(t - bestAny.t) <= OUTER
      && Math.abs(t - bestAny.t) < Math.abs((bestAny.dev ?? 0) / 1000)) {
      this.extra++; tg = bestAny; // ближчий удар витісняє попередній
    }
    if (!tg) { this.extra++; return { kind: 'extra', dev: nearDev }; }
    const dev = (t - tg.t) * 1000;
    tg.dev = dev; tg.dt = t;
    tg.state = Math.abs(dev) <= this.tol ? 'hit' : 'mistimed';
    return { kind: tg.state, dev };
  }

  /** Позначає цілі, вікно яких закрилось, як пропущені; повертає точності завершених тактів. */
  update(now: number): number[] {
    const close = OUTER + 0.05 + Math.max(0, this.offset);
    for (const g of this.targets) if (g.state === 'open' && now > g.t + close) g.state = 'missed';
    const out: number[] = [];
    for (;;) {
      const bar = this.targets.filter((g) => g.bar === this.nextBar);
      if (!bar.length || bar.some((g) => g.state === 'open')) break;
      out.push(bar.filter((g) => g.state === 'hit').length / bar.length);
      this.nextBar++;
    }
    return out;
  }

  private devs(): number[] {
    return this.targets.filter((g) => g.dev !== undefined).sort((a, b) => a.dt! - b.dt!).map((g) => g.dev!);
  }

  rolling(): Rolling {
    const d = this.devs(), l8 = d.slice(-8), l16 = d.slice(-16);
    const recent = this.targets.filter((g) => g.state !== 'open').slice(-8);
    return {
      n: d.length,
      mean8: l8.length >= 3 ? mean(l8) : null,
      std16: l16.length >= 4 ? std(l16) : null,
      accuracy: recent.length ? recent.filter((g) => g.state === 'hit').length / recent.length : 0,
    };
  }

  finalize(now: number): Summary {
    const exp = this.targets.filter((g) => g.t <= now);
    for (const g of exp) if (g.state === 'open') g.state = 'missed';
    const d = this.devs();
    const m = d.length >= 8 ? mean(d) : null;
    return {
      expected: exp.length,
      hits: exp.filter((g) => g.state === 'hit').length,
      mistimed: exp.filter((g) => g.state === 'mistimed').length,
      missed: exp.filter((g) => g.state === 'missed').length,
      extra: this.extra,
      hitPct: exp.length ? (100 * exp.filter((g) => g.state === 'hit').length) / exp.length : 0,
      mean: d.length ? mean(d) : null,
      std: d.length >= 2 ? std(d) : null,
      tendency: tendencyOf(m),
      devs: d,
    };
  }
}
