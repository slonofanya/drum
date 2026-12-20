// Чисте зіставлення очікуваних кроків з ударами (спільне для мікрофона й демо).
export type Status = 'green' | 'yellow' | 'red' | 'pending';
export interface Expected { t: number; bar: number; step: number }
export interface StepResult extends Expected { status: Status; devMs: number | null }
export interface Extra { t: number; flam: boolean }
export interface MatchOut { steps: StepResult[]; extras: Extra[] }

export const YELLOW_S = 0.1;
export const FLAM_S = 0.05;
const GHOST_S = 0.06;

/** hits — відсортовані; ignore — часи кроків, удар поруч з якими нейтральний (ghost). */
export function match(exp: Expected[], hits: number[], now: number, tolS: number, ignore: number[]): MatchOut {
  const used = new Array<boolean>(hits.length).fill(false);
  const steps: StepResult[] = exp.map((e) => {
    let best = -1, bd = Infinity;
    for (let i = 0; i < hits.length; i++) {
      if (used[i]) continue;
      const d = Math.abs(hits[i] - e.t);
      if (d <= YELLOW_S && d < bd) { bd = d; best = i; }
    }
    if (best >= 0) {
      used[best] = true;
      const dev = hits[best] - e.t;
      return { ...e, status: Math.abs(dev) <= tolS ? 'green' : 'yellow', devMs: dev * 1000 };
    }
    return { ...e, status: now > e.t + YELLOW_S + 0.02 ? 'red' : 'pending', devMs: null };
  });
  const extras: Extra[] = [];
  const first = exp.length ? exp[0].t - 0.15 : -Infinity;
  for (let i = 0; i < hits.length; i++) {
    if (used[i] || hits[i] < first) continue;
    if (ignore.some((g) => Math.abs(hits[i] - g) <= GHOST_S)) continue;
    extras.push({ t: hits[i], flam: i > 0 && hits[i] - hits[i - 1] <= FLAM_S });
  }
  return { steps, extras };
}

export interface Summary {
  expected: number; green: number; yellow: number; red: number; hitPct: number;
  meanMs: number; sigmaMs: number; tendency: 'rush' | 'drag' | 'even';
  extra: number; flams: number; perBar: number[]; devs: number[];
}

export function summarize(m: MatchOut, bars: number): Summary {
  const done = m.steps.filter((s) => s.status !== 'pending');
  const green = done.filter((s) => s.status === 'green').length;
  const yellow = done.filter((s) => s.status === 'yellow').length;
  const red = done.filter((s) => s.status === 'red').length;
  const devs = done.filter((s) => s.devMs !== null).map((s) => s.devMs as number);
  const mean = devs.length ? devs.reduce((a, b) => a + b, 0) / devs.length : 0;
  const sigma = devs.length ? Math.sqrt(devs.reduce((a, b) => a + (b - mean) ** 2, 0) / devs.length) : 0;
  const perBar: number[] = [];
  for (let b = 0; b < bars; b++) {
    const bs = done.filter((s) => s.bar === b);
    perBar.push(bs.length ? Math.round((100 * bs.filter((s) => s.status !== 'red').length) / bs.length) : 0);
  }
  return {
    expected: done.length, green, yellow, red, hitPct: done.length ? Math.round((100 * (green + yellow)) / done.length) : 0,
    meanMs: mean, sigmaMs: sigma, tendency: mean < -8 ? 'rush' : mean > 8 ? 'drag' : 'even',
    extra: m.extras.filter((e) => !e.flam).length, flams: m.extras.filter((e) => e.flam).length, perBar, devs,
  };
}
