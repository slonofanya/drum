import { changed, erased } from '../../sync/signal';

/** Налаштування сторінки: лише ключі drum.lab.listen.*; з пам'ятевим фолбеком. */
const P = 'drum.lab.listen.';
const mem = new Map<string, string>();
let ok = true;
try { localStorage.setItem(P + 'probe', '1'); localStorage.removeItem(P + 'probe'); } catch { ok = false; }

function get(k: string): string | null {
  if (!ok) return mem.get(k) ?? null;
  try { return localStorage.getItem(P + k); } catch { return mem.get(k) ?? null; }
}
function set(k: string, v: string): void {
  mem.set(k, v);
  if (!ok) return;
  try { localStorage.setItem(P + k, v); changed(); } catch { ok = false; }
}
const num = (k: string, d: number, lo: number, hi: number): number => {
  const n = Number(get(k));
  return get(k) !== null && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFF: Record<Difficulty, { label: string; tol: number }> = {
  easy: { label: 'Легко', tol: 80 }, normal: { label: 'Норма', tol: 50 }, hard: { label: 'Складно', tol: 30 },
};
export interface Noise { path: string; v: [number, number, number] }

export const store = {
  /** Затримка в мс або null, якщо калібрування не проходили. */
  latency: (): number | null => (get('latency') === null ? null : num('latency', 0, -50, 600)),
  setLatency: (ms: number): void => set('latency', String(Math.round(ms))),
  sensitivity: (): number => num('sensitivity', 0.5, 0, 1),
  setSensitivity: (v: number): void => set('sensitivity', String(v)),
  difficulty: (): Difficulty => { const d = get('difficulty'); return d === 'easy' || d === 'hard' ? d : 'normal'; },
  setDifficulty: (d: Difficulty): void => set('difficulty', d),
  noise: (): Noise | null => {
    try {
      const o = JSON.parse(get('noise') ?? 'null') as Noise | null;
      return o && Array.isArray(o.v) && o.v.length === 3 && o.v.every((x) => Number.isFinite(x)) ? o : null;
    } catch { return null; }
  },
  setNoise: (n: Noise): void => set('noise', JSON.stringify(n)),
  view: (): 'highway' | 'staff' => (get('view') === 'staff' ? 'staff' : 'highway'),
  setView: (v: 'highway' | 'staff'): void => set('view', v),
  tempoPct: (): number => Math.round(num('tempoPct', 100, 50, 100) / 5) * 5,
  setTempoPct: (v: number): void => set('tempoPct', String(v)),
  loop: (): number => { const n = num('loop', 4, 1, 8); return [1, 2, 4, 8].includes(n) ? n : 4; },
  setLoop: (v: number): void => set('loop', String(v)),
  haptics: (): boolean => get('haptics') !== '0',
  setHaptics: (v: boolean): void => set('haptics', v ? '1' : '0'),
  /** Лише числа/літера оцінки/дата — окремо від числового best (зворотна сумісність). */
  bestMeta: (preset: string, d: Difficulty): { acc: number; grade: string; date: string } | null => {
    try { const o = JSON.parse(get(`bestmeta.${preset}.${d}`) ?? 'null'); return o && typeof o.acc === 'number' ? o : null; } catch { return null; }
  },
  setBestMeta: (preset: string, d: Difficulty, m: { acc: number; grade: string; date: string }): void => set(`bestmeta.${preset}.${d}`, JSON.stringify(m)),
  best: (preset: string, d: Difficulty): number => num(`best.${preset}.${d}`, 0, 0, 1e9),
  setBest: (preset: string, d: Difficulty, s: number): void => set(`best.${preset}.${d}`, String(Math.round(s))),
  clearAll: (): void => {
    mem.clear();
    erased('lab-d', 'lab-d-device');
    if (!ok) return;
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(P)) localStorage.removeItem(k);
    } catch { /* ігноруємо */ }
  },
};
