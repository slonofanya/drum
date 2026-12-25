import type { Lane } from '../audio/detector';
import { LANES, LANE_LABEL } from '../audio/detector';
import type { Judge } from './judge';

export interface LaneStat { lane: Lane; total: number; hit: number; miss: number; mean: number }
export type Grade = 'S' | 'A' | 'B' | 'C';
export const gradeOf = (pct: number): Grade => (pct >= 95 ? 'S' : pct >= 85 ? 'A' : pct >= 70 ? 'B' : 'C');
export interface Summary {
  total: number; hitPct: number; mean: number; std: number; trend: 'rush' | 'drag' | 'even';
  grade: Grade; lanes: LaneStat[]; score: number; maxCombo: number; counts: Judge['counts']; extras: number; lowConf: number;
}
const TREND_MS = 5;

export function summarize(j: Judge): Summary {
  const total = j.notes.length;
  const hits = j.counts.PERFECT + j.counts.GOOD;
  const ms = j.devs.filter((d) => d.v !== 'WRONG').map((d) => d.dt * 1000);
  const mean = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0;
  const std = ms.length > 1 ? Math.sqrt(ms.reduce((a, b) => a + (b - mean) ** 2, 0) / (ms.length - 1)) : 0;
  const lanes = LANES.map((lane): LaneStat => {
    const ns = j.notes.filter((n) => n.lane === lane);
    const h = ns.filter((n) => n.result && (n.result.v === 'PERFECT' || n.result.v === 'GOOD')).length;
    const d = j.devs.filter((x) => x.lane === lane && x.v !== 'WRONG').map((x) => x.dt * 1000);
    return { lane, total: ns.length, hit: h, miss: ns.filter((n) => n.result?.v === 'MISS').length, mean: d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0 };
  });
  return {
    total, hitPct: total ? (hits / total) * 100 : 0, mean, std,
    trend: mean < -TREND_MS ? 'rush' : mean > TREND_MS ? 'drag' : 'even',
    grade: gradeOf(total ? (hits / total) * 100 : 0), lanes, score: j.score, maxCombo: j.maxCombo, counts: j.counts, extras: j.extras, lowConf: j.lowConf,
  };
}

export const TREND_TEXT = { rush: 'поспішаєте', drag: 'відстаєте', even: 'тримаєте рівно' } as const;
const sgn = (n: number): string => `${n > 0 ? '+' : ''}${n.toFixed(0)}`;

export function summaryText(s: Summary, preset: string, bpm: number, diff: string): string {
  const c = s.counts;
  return [
    `Слухай · Гра — ${preset}, ${bpm} BPM, ${diff}`,
    `Оцінка ${s.grade}. Влучань: ${s.hitPct.toFixed(0)}% (${c.PERFECT + c.GOOD}/${s.total}); рахунок ${s.score}; комбо ${s.maxCombo}`,
    `Середнє відхилення: ${sgn(s.mean)} мс; стабільність σ: ${s.std.toFixed(0)} мс; ${TREND_TEXT[s.trend]}`,
    s.lanes.map((l) => `${LANE_LABEL[l.lane]}: ${l.hit}/${l.total} (${sgn(l.mean)} мс)`).join('; '),
  ].join('\n');
}
