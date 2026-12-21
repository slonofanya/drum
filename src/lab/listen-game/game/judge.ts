import type { HitEvent, Lane } from '../audio/detector';
import type { Note, Verdict } from './chart';

export const LOW_CONF = 0.5;
/** Межа EARLY/LATE у допусках: далі — промах. */
export const MISS_K = 1.6;

export interface Marker { t: number; lane: Lane; kind: 'wrong' | 'low' | 'extra'; text: string }
export interface Judged { v: Verdict; dt: number; lane: Lane; t: number; note?: Note; low?: boolean }

export class Judge {
  score = 0;
  combo = 0;
  maxCombo = 0;
  counts: Record<Verdict, number> = { PERFECT: 0, GOOD: 0, EARLY: 0, LATE: 0, MISS: 0, WRONG: 0 };
  /** Ноти раніше цього часу не оцінюються (вмикання оцінювання посеред перегляду). */
  from = -Infinity;
  extras = 0;
  lowConf = 0;
  /** Відхилення (сек) усіх зарахованих ударів: {lane, dt, verdict}. */
  devs: { lane: Lane; dt: number; v: Verdict }[] = [];
  /** Для показу в UI. */
  onJudge: ((j: Judged) => void) | null = null;
  onMarker: ((m: Marker) => void) | null = null;

  constructor(public notes: Note[], public tol: number /* сек */) {}

  get multiplier(): number { return Math.min(4, 1 + Math.floor(this.combo / 10)); }

  private award(v: Verdict, j: Judged): void {
    this.counts[v]++;
    const base = v === 'PERFECT' ? 100 : v === 'GOOD' ? 60 : v === 'EARLY' || v === 'LATE' ? 30 : 0;
    if (v === 'PERFECT' || v === 'GOOD') { this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo); this.score += Math.round(base * this.multiplier); }
    else { this.combo = 0; this.score += base; }
    this.onJudge?.({ ...j, v });
  }

  /** Подія удару (час уже з поправкою на затримку). */
  hit(e: HitEvent): void {
    const win = this.tol * MISS_K;
    const low = e.conf < LOW_CONF;
    if (low) this.lowConf++;
    let best: Note | null = null;
    let bestSame = false;
    for (const n of this.notes) {
      if (n.result) continue;
      const d = Math.abs(e.t - n.time);
      if (d > win) { if (n.time > e.t) break; continue; }
      const same = n.lane === e.lane;
      // для низької впевненості лінія не має значення
      const ok = same || low;
      if (!ok && d > this.tol) continue;
      if (!best || (same && !bestSame) || (same === bestSame && d < Math.abs(e.t - best.time))) { best = n; bestSame = same; }
    }
    if (!best) {
      this.extras++;
      this.onMarker?.({ t: e.t, lane: e.lane, kind: low ? 'low' : 'extra', text: low ? '?' : '+' });
      return;
    }
    const dt = e.t - best.time;
    const adt = Math.abs(dt);
    if (!bestSame && !low) {
      best.result = { v: 'WRONG', dt };
      this.devs.push({ lane: best.lane, dt, v: 'WRONG' });
      this.onMarker?.({ t: e.t, lane: e.lane, kind: 'wrong', text: '✕' });
      this.award('WRONG', { v: 'WRONG', dt, lane: e.lane, t: e.t, note: best });
      return;
    }
    const v: Verdict = adt <= this.tol * 0.4 ? 'PERFECT' : adt <= this.tol ? 'GOOD' : dt < 0 ? 'EARLY' : 'LATE';
    best.result = { v, dt };
    this.devs.push({ lane: best.lane, dt, v });
    if (low) this.onMarker?.({ t: e.t, lane: e.lane, kind: 'low', text: '?' });
    this.award(v, { v, dt, lane: best.lane, t: e.t, note: best, low });
  }

  /** Позначає пропущені ноти, час яких уже минув за межі вікна. */
  tick(now: number): void {
    const lim = now - this.tol * MISS_K;
    for (const n of this.notes) {
      if (n.time > lim) break;
      if (!n.result && n.time >= this.from) { n.result = { v: 'MISS', dt: 0 }; this.award('MISS', { v: 'MISS', dt: 0, lane: n.lane, t: n.time, note: n }); }
    }
  }

  get done(): boolean { return this.notes.every((n) => n.result); }
}
