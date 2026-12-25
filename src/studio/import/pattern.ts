import { emptyTracks, TRACKS, type Tracks } from '../presets';
import type { Grid, Onset } from './types';

const q = (a: number[], f: number): number => { const s = [...a].sort((p, r) => p - r); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * f))] : 0; };
const med = (a: number[]): number => q(a, 0.5);

/** Квантує онсети у такти по 16 кроків. Повертає порожній список, якщо повного такту немає. */
export function buildBars(onsets: Onset[], g: Grid, duration: number, swing = 0): Tracks[] {
  return buildBarsStat(onsets, g, duration, swing).bars;
}

/** Те саме, що buildBars, але ще рахує удари, що не потрапили в жоден крок (поза тактами, відкинуті слабкі). */
export function buildBarsStat(onsets: Onset[], g: Grid, duration: number, swing = 0): { bars: Tracks[]; skipped: number } {
  const nSteps = Math.floor((duration - g.phase) / g.step);
  const bars = Math.floor((nSteps - g.downbeat) / 16);
  if (bars < 1) return { bars: [], skipped: onsets.length };
  let skipped = 0;
  const out: Tracks[] = Array.from({ length: bars }, emptyTracks);
  const snareMed = q(onsets.filter((o) => o.band === 'snare').map((o) => o.s), 0.75);
  const hatMed = med(onsets.filter((o) => o.band === 'hat').map((o) => o.s));
  const sd = swing / 200;
  const place = (o: Onset): { bar: number; step: number } | null => {
    let x = (o.t - g.phase) / g.step;
    const n0 = Math.round(x);
    if (n0 % 2 !== 0) x -= sd; // знімаємо затримку swing перед округленням
    const rel = Math.round(x) - g.downbeat;
    if (rel < 0) return null;
    const bar = Math.floor(rel / 16);
    return bar < bars ? { bar, step: rel % 16 } : null;
  };
  const snareAt = new Set<string>();
  for (const o of onsets) if (o.band === 'snare' && o.s >= 0.45 * snareMed) { const p = place(o); if (p) snareAt.add(`${p.bar}:${p.step}`); }
  for (const o of onsets) {
    const p = place(o);
    if (!p) { skipped++; continue; }
    const t = out[p.bar];
    if (o.band === 'kick') t.kick[p.step] = 1;
    else if (o.band === 'snare') { if (o.s >= 0.45 * snareMed) t.snare[p.step] = 1; else t.ghost[p.step] = 1; }
    else {
      // Високі частоти малого дають «фантомний» хет на тому ж кроці — відкидаємо слабкі.
      if (snareAt.has(`${p.bar}:${p.step}`) && o.s < 0.6 * hatMed) { skipped++; continue; }
      if (o.open) t.ride[p.step] = 1; else t.hat[p.step] = 1;
    }
  }
  return { bars: out, skipped };
}

/** Індекси тактів, що лишаються після відкидання однакових сусідніх; порожні такти пропускаються. */
export function dedupeConsecutive(bars: Tracks[]): number[] {
  const keep: number[] = [];
  let prev = '';
  bars.forEach((t, i) => {
    if (hits(t) === 0) return;
    const k = key(t);
    if (k !== prev) keep.push(i);
    prev = k;
  });
  return keep;
}

export const hits = (t: Tracks): number => TRACKS.reduce((a, k) => a + t[k].filter(Boolean).length, 0);
const key = (t: Tracks): string => TRACKS.map((k) => t[k].join('')).join('|');
const dist = (a: Tracks, b: Tracks): number => TRACKS.reduce((s, k) => s + a[k].reduce((d, v, i) => d + ((v ? 1 : 0) !== (b[k][i] ? 1 : 0) ? 1 : 0), 0), 0);

/** Репрезентативний такт: найчастіший патерн; при рівності — з найменшою сумою відстаней Геммінга (медіанний). Порожні такти ігноруються. */
export function representative(bars: Tracks[]): number {
  const idx = bars.map((_, i) => i).filter((i) => hits(bars[i]) >= 3);
  const pool = idx.length ? idx : bars.map((_, i) => i);
  const freq = new Map<string, number>();
  for (const i of pool) freq.set(key(bars[i]), (freq.get(key(bars[i])) ?? 0) + 1);
  const top = Math.max(...pool.map((i) => freq.get(key(bars[i])) ?? 0));
  const cand = pool.filter((i) => (freq.get(key(bars[i])) ?? 0) === top);
  let best = cand[0], bestD = Infinity;
  for (const i of cand) {
    const d = pool.reduce((s, j) => s + dist(bars[i], bars[j]), 0);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}
