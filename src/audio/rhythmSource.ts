import { section } from '../content';
import { parseGrid } from '../ui/rhythms';
import { emptyPattern, type Pattern, type TrackId } from './pattern';

export interface Rhythm { title: string; pattern: Pattern }

// Коди рядків книжечки → доріжки програвача (райд і хет ногою звучать як хет, обідок як «привид»).
const MAP: Record<string, TrackId> = { HH: 'hh', RD: 'hh', HF: 'hh', SD: 'sd', RS: 'gh', BD: 'bd' };

let cache: Rhythm[] | null = null;

/** Ритми з розділу «Рудименти та ритми» (content/). */
export function bookRhythms(): Rhythm[] {
  if (cache) return cache;
  const out: Rhythm[] = [];
  let title = '';
  for (const b of section('rhythms').blocks) {
    if (b.type === 'h3') title = b.text;
    else if (b.type === 'code' && title) {
      const { steps, rows } = parseGrid(b.lines);
      if (steps.length !== 12 && steps.length !== 16) continue;
      const p = emptyPattern(steps.length as 12 | 16, 1);
      for (const r of rows) {
        const t = MAP[r.code];
        if (!t) continue;
        r.cells.forEach((c, i) => { if (c !== '.') p.tracks[t][i] = 1; });
      }
      out.push({ title, pattern: p });
    }
  }
  cache = out;
  return out;
}

// Пісня → номер ритму з книжечки (за замовчуванням «Базовий рок-біт»).
const SONG_RHYTHM: Record<string, number> = {
  'we will rock you': 6,
  'seven nation army': 6,
  'back in black': 1,
  'billie jean': 5,
};

export function defaultRhythmIndex(songTitle: string): number {
  const n = SONG_RHYTHM[songTitle.trim().toLowerCase()] ?? 1;
  const list = bookRhythms();
  return Math.min(list.length - 1, Math.max(0, n - 1));
}
