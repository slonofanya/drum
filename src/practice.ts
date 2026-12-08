import type { DiaryEntry } from './state';
import { minutesNum, normName, parseBpm, type Exercise, type Goals } from './validate';

export const SEED_EXERCISES: Exercise[] = ([
  ['single-stroke-roll', 'Single Stroke Roll'], ['double-stroke-open-roll', 'Double Stroke Open Roll'],
  ['five-stroke-roll', 'Five Stroke Roll'], ['six-stroke-roll', 'Six Stroke Roll'], ['seven-stroke-roll', 'Seven Stroke Roll'],
  ['nine-stroke-roll', 'Nine Stroke Roll'], ['single-paradiddle', 'Single Paradiddle'], ['double-paradiddle', 'Double Paradiddle'],
  ['paradiddle-diddle', 'Paradiddle-diddle'], ['flam', 'Flam'], ['flam-tap', 'Flam Tap'], ['flam-accent', 'Flam Accent'],
  ['flamacue', 'Flamacue'], ['drag', 'Drag'], ['lesson-25', 'Lesson 25'],
] as const).map(([slug, title]) => ({ id: `ex-${slug}`, title, kind: 'rudiment' as const }));

// ---------- Дати (календарні рядки YYYY-MM-DD, без мілісекунд) ----------
const p2 = (n: number) => String(n).padStart(2, '0');
const parse = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
};
const fmt = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const addDays = (s: string, n: number): string => {
  const d = parse(s) ?? new Date();
  return fmt(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
/** Понеділок тижня, до якого належить дата. */
export const weekStart = (s: string): string => {
  const d = parse(s) ?? new Date();
  return addDays(fmt(d), -((d.getDay() + 6) % 7));
};

/** Хвилини за днями; майбутні дати та записи без хвилин ігноруються. */
export function minutesByDay(diary: DiaryEntry[], todayStr: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const e of diary) {
    if (!parse(e.date) || e.date > todayStr) continue;
    const m = minutesNum(e.minutes);
    if (m > 0) map.set(e.date, (map.get(e.date) ?? 0) + m);
  }
  return map;
}

export interface Streak { days: number; restUsedThisWeek: boolean; practicedToday: boolean }

/** Серія днів. Сьогодні без практики серію не обриває. Один день відпочинку на ISO-тиждень закриває розрив. */
export function streak(diary: DiaryEntry[], todayStr: string): Streak {
  const by = minutesByDay(diary, todayStr);
  const practicedToday = by.has(todayStr);
  if (!by.size) return { days: 0, restUsedThisWeek: false, practicedToday };
  const first = [...by.keys()].sort()[0];
  const rest = new Set<string>();
  let cur = practicedToday ? todayStr : addDays(todayStr, -1);
  let days = 0;
  while (cur >= first) {
    if (by.has(cur)) days++;
    else {
      const w = weekStart(cur);
      if (rest.has(w)) break;
      rest.add(w);
    }
    cur = addDays(cur, -1);
  }
  // Якщо серія почалась із відпочинку наприкінці — він не рахується (cur >= first гарантує, що минуле є).
  return { days, restUsedThisWeek: rest.has(weekStart(todayStr)), practicedToday };
}

export interface Progress { todayMin: number; weekDays: number; weekMin: number }
export function progress(diary: DiaryEntry[], todayStr: string): Progress {
  const by = minutesByDay(diary, todayStr);
  const ws = weekStart(todayStr);
  let weekDays = 0;
  let weekMin = 0;
  for (const [d, m] of by) if (d >= ws) { weekDays++; weekMin += m; }
  return { todayMin: Math.round((by.get(todayStr) ?? 0) * 10) / 10, weekDays, weekMin };
}

export const goalsOn = (g: Goals): boolean => g.minutesPerDay > 0 || g.daysPerWeek > 0;

// ---------- Вправи й темп ----------
export function entryMatches(e: DiaryEntry, ex: Exercise): boolean {
  return e.exerciseId ? e.exerciseId === ex.id : normName(e.item) === normName(ex.title);
}

export interface TempoPoint { date: string; bpm: number; minutes: number; all: { bpm: number; minutes: number }[] }

/** Точки по днях: найвищий BPM за день; без BPM та майбутні відкидаються. */
export function tempoPoints(diary: DiaryEntry[], ex: Exercise, todayStr: string): TempoPoint[] {
  const by = new Map<string, TempoPoint>();
  for (const e of diary) {
    if (!entryMatches(e, ex) || e.date > todayStr || !parse(e.date)) continue;
    const bpm = parseBpm(e.bpm);
    if (bpm === null) continue;
    const rec = { bpm, minutes: minutesNum(e.minutes) };
    const p = by.get(e.date);
    if (p) { p.all.push(rec); p.bpm = Math.max(p.bpm, bpm); p.minutes += rec.minutes; }
    else by.set(e.date, { date: e.date, bpm, minutes: rec.minutes, all: [rec] });
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
}
