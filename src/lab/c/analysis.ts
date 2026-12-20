/** Чисті функції: зіставлення ударів зі слотами, статистика, тренер. Відхилення: + = пізно, − = рано (мс). */
export type Target = 'quarters' | 'eighths';
export interface Matched { slot: number; dev: number; role: 'beat' | 'and'; bar: number; inTol: boolean }
export interface Analysis {
  bars: number; expected: number; hits: number; inexact: number; missed: number; extra: number; bonus: number;
  hitPct: number | null; mean: number | null; std: number | null; meanBeat: number | null; meanAnd: number | null;
  barAcc: number[]; barMean: (number | null)[]; devs: number[]; matched: Matched[];
}
export interface Session {
  v: 1; id: string; ts: number; bpm: number; mode: 'real' | 'demo'; target: Target; bars: number;
  hitPct: number | null; mean: number | null; std: number | null; missed: number; extra: number; barAcc: number[];
}
export const COUNT_IN_BEATS = 4;
export const MAX_WINDOW = 0.15;

export function mean(a: number[]): number | null { return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null; }
export function std(a: number[]): number | null {
  const m = mean(a); if (m === null || a.length < 2) return a.length ? 0 : null;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length);
}

/** Найближчий слот-вісімка (відносно t0 — початок відліку); повертає відхилення в мс. */
export function nearestSlot(t: number, t0: number, bpm: number): { slot: number; dev: number } {
  const step = 30 / bpm;
  const slot = Math.round((t - t0) / step);
  return { slot, dev: (t - t0 - slot * step) * 1000 };
}

/** t0 — час першої долі відліку; відлік (1 такт) не оцінюється; endT — момент Стоп. */
export function analyze(hitTimes: number[], t0: number, endT: number, bpm: number, target: Target, tolMs: number): Analysis {
  const step = 30 / bpm;
  const win = Math.min(step / 2, MAX_WINDOW);
  const firstSlot = COUNT_IN_BEATS * 2;
  const bars = Math.max(0, Math.floor((endT - t0) / (step * 8)) - 1);
  const lastSlot = firstSlot + bars * 8;
  const best = new Map<number, number>();
  let extra = 0;
  for (const t of [...hitTimes].sort((a, b) => a - b)) {
    const { slot, dev } = nearestSlot(t, t0, bpm);
    if (slot < firstSlot || slot >= lastSlot) continue;
    if (Math.abs(dev) / 1000 > win) { extra++; continue; }
    const prev = best.get(slot);
    if (prev === undefined) best.set(slot, dev);
    else { extra++; if (Math.abs(dev) < Math.abs(prev)) best.set(slot, dev); }
  }
  const matched: Matched[] = [];
  let expected = 0, hits = 0, inexact = 0, missed = 0, bonus = 0;
  const barHit = new Array(bars).fill(0), barExp = new Array(bars).fill(0);
  const barDevs: number[][] = Array.from({ length: bars }, () => []);
  for (let s = firstSlot; s < lastSlot; s++) {
    const role = s % 2 === 0 ? 'beat' : 'and';
    const bar = Math.floor((s - firstSlot) / 8);
    const exp = target === 'eighths' || role === 'beat';
    const dev = best.get(s);
    if (exp) { expected++; barExp[bar]++; }
    if (dev === undefined) { if (exp) missed++; continue; }
    const inTol = Math.abs(dev) <= tolMs;
    matched.push({ slot: s, dev, role, bar, inTol });
    barDevs[bar].push(dev);
    if (exp) { if (inTol) { hits++; barHit[bar]++; } else inexact++; } else bonus++;
  }
  const devs = matched.map((m) => m.dev);
  return {
    bars, expected, hits, inexact, missed, extra, bonus,
    hitPct: expected ? (hits / expected) * 100 : null,
    mean: mean(devs), std: std(devs),
    meanBeat: mean(matched.filter((m) => m.role === 'beat').map((m) => m.dev)),
    meanAnd: mean(matched.filter((m) => m.role === 'and').map((m) => m.dev)),
    barAcc: barHit.map((h, i) => (barExp[i] ? (h / barExp[i]) * 100 : 0)),
    barMean: barDevs.map(mean), devs, matched,
  };
}

export function histogram(devs: number[], lim = 100, bin = 10): { from: number; n: number }[] {
  const out: { from: number; n: number }[] = [];
  for (let f = -lim; f < lim; f += bin) out.push({ from: f, n: 0 });
  for (const d of devs) {
    const i = Math.min(out.length - 1, Math.max(0, Math.floor((d + lim) / bin)));
    out[i].n++;
  }
  return out;
}

export function toSession(a: Analysis, bpm: number, mode: 'real' | 'demo', target: Target, ts: number): Session {
  return {
    v: 1, id: `${ts}-${Math.floor(ts % 997)}`, ts, bpm, mode, target, bars: a.bars,
    hitPct: a.hitPct, mean: a.mean, std: a.std, missed: a.missed, extra: a.extra, barAcc: a.barAcc,
  };
}

const r = (x: number) => Math.round(Math.abs(x));
/** Правила тренера (без ШІ та мережі): 2–3 поради за пріоритетом. */
export function coach(a: Analysis): string[] {
  const tips: string[] = [];
  if (a.mean === null) return ['Недостатньо влучань, щоб щось порадити. Збільш чутливість у калібруванні або зменш темп.'];
  if (a.hitPct !== null && a.hitPct < 70) tips.push(`Багато пропусків (влучань ${Math.round(a.hitPct)}%). Зменш темп на 10 BPM і додай чутливості.`);
  if (a.meanAnd !== null && a.meanBeat !== null && Math.abs(a.meanAnd - a.meanBeat) > 8) {
    const d = a.meanAnd - a.meanBeat;
    tips.push(`Ти ${d < 0 ? 'поспішаєш' : 'гальмуєш'} на ${r(d)} мс у других вісімках («і») відносно долі.`);
  }
  if (Math.abs(a.mean) > 10) tips.push(`Ти ${a.mean < 0 ? 'поспішаєш' : 'гальмуєш'} у середньому на ${r(a.mean)} мс.${a.mean < 0 ? ' Спробуй «сидіти» на кліку.' : ' Подумки грай трохи попереду кліку.'}`);
  if (a.std !== null && a.std > 25) tips.push(`Нестабільно: розкид ±${r(a.std)} мс. Спробуй повільніший BPM.`);
  if (!tips.length) tips.push('Рівно й стабільно — чудово! Наступного разу підніми темп на 5 BPM.');
  return tips.slice(0, 3);
}

/** Офсет латентності: медіана різниць (удар − найближчий клік), мс; null якщо замало збігів. */
export function latencyOffset(clicks: number[], hits: number[]): number | null {
  const d: number[] = [];
  for (const c of clicks) {
    let b: number | null = null;
    for (const h of hits) if (Math.abs(h - c) < 0.3 && (b === null || Math.abs(h - c) < Math.abs(b - c))) b = h;
    if (b !== null) d.push((b - c) * 1000);
  }
  if (d.length < 4) return null;
  d.sort((x, y) => x - y);
  const m = d.length >> 1;
  return d.length % 2 ? d[m] : (d[m - 1] + d[m]) / 2;
}
