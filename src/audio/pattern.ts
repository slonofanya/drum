/** Модель ритму без DOM: сітка кроків × доріжки. Подібна до mini-нотації Strudel (toMini). */
export type TrackId = 'hh' | 'sd' | 'gh' | 'bd';
export const TRACKS: TrackId[] = ['hh', 'sd', 'gh', 'bd'];
export const TRACK_NAME: Record<TrackId, string> = { hh: 'Хет', sd: 'Малий', gh: 'Привид (ghost)', bd: 'Бочка' };
const STRUDEL: Record<TrackId, string> = { hh: 'hh', sd: 'sd', gh: 'rim', bd: 'bd' };

export interface Pattern {
  steps: 12 | 16; // кроків на такт
  bars: 1 | 2;
  tracks: Record<TrackId, number[]>; // довжина steps*bars, значення 0|1
}

export const BPM_LO = 40;
export const BPM_HI = 200;

export function emptyPattern(steps: 12 | 16 = 16, bars: 1 | 2 = 1): Pattern {
  const mk = () => new Array<number>(steps * bars).fill(0);
  return { steps, bars, tracks: { hh: mk(), sd: mk(), gh: mk(), bd: mk() } };
}

export function clonePattern(p: Pattern): Pattern {
  return { steps: p.steps, bars: p.bars, tracks: { hh: [...p.tracks.hh], sd: [...p.tracks.sd], gh: [...p.tracks.gh], bd: [...p.tracks.bd] } };
}

/** Змінює кількість тактів: 2-й такт копіює 1-й; повернення до 1 відкидає 2-й. */
export function withBars(p: Pattern, bars: 1 | 2): Pattern {
  if (p.bars === bars) return p;
  const q = emptyPattern(p.steps, bars);
  for (const t of TRACKS) for (let i = 0; i < q.tracks[t].length; i++) q.tracks[t][i] = p.tracks[t][i % p.steps] ?? 0;
  return q;
}

export function sanitizePattern(raw: unknown): Pattern | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.steps !== 12 && o.steps !== 16) return null;
  if (o.bars !== 1 && o.bars !== 2) return null;
  const tr = o.tracks as Record<string, unknown> | undefined;
  if (!tr || typeof tr !== 'object') return null;
  const p = emptyPattern(o.steps, o.bars);
  for (const t of TRACKS) {
    const a = tr[t];
    if (!Array.isArray(a) || a.length !== p.steps * p.bars) return null;
    p.tracks[t] = a.map((v) => (v ? 1 : 0));
  }
  return p;
}

export function samePattern(a: Pattern, b: Pattern): boolean {
  return a.steps === b.steps && a.bars === b.bars && TRACKS.every((t) => a.tracks[t].every((v, i) => v === b.tracks[t][i]));
}

/** Підписи кроків: «1 e & a» для 16, «1 t l» для 12. */
export function stepLabels(steps: 12 | 16): string[] {
  const sub = steps === 16 ? ['', 'e', '&', 'a'] : ['', 't', 'l'];
  return Array.from({ length: steps }, (_, i) => {
    const per = sub.length;
    const k = i % per;
    return k === 0 ? String(i / per + 1) : sub[k];
  });
}

/** Повна назва кроку для скрінрідерів: «2 e». */
export function stepName(steps: 12 | 16, i: number): string {
  const per = steps === 16 ? 4 : 3;
  const l = stepLabels(steps)[i % steps];
  return /^\d$/.test(l) ? l : `${Math.floor((i % steps) / per) + 1} ${l}`;
}

/** Текст у mini-нотації Strudel: по рядку на доріжку. */
export function toMini(p: Pattern, bpm: number): string {
  const lines = TRACKS.map((t) => {
    const bars: string[] = [];
    for (let b = 0; b < p.bars; b++) {
      const cells = p.tracks[t].slice(b * p.steps, (b + 1) * p.steps).map((v) => (v ? STRUDEL[t] : '~'));
      bars.push(`[${cells.join(' ')}]`);
    }
    return `  s("${bars.join(' ')}")`;
  });
  return `stack(\n${lines.join(',\n')}\n).slow(${p.bars}).cpm(${bpm}/4)`;
}

/** «~81» → 81; «80–90» → 80; інакше 100. */
export function parseBpmText(v: string | number | undefined): number {
  const m = /\d+(?:[.,]\d+)?/.exec(String(v ?? '').replace(/\\/g, ''));
  const n = m ? Number(m[0].replace(',', '.')) : 100;
  return clampBpm(n);
}

export function clampBpm(n: number): number {
  if (!Number.isFinite(n)) return 100;
  return Math.min(BPM_HI, Math.max(BPM_LO, Math.round(n)));
}

export function sanitizePlayerBpm(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? clampBpm(v) : undefined;
}
