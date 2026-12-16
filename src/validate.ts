export const BPM_MIN = 20;
export const BPM_MAX = 300;

export const clampBpm = (n: number): number => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(n)));

/** Повертає число BPM або null. */
export function parseBpm(v: string): number | null {
  const s = v.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n >= BPM_MIN && n <= BPM_MAX ? n : null;
}

export function parseMinutes(v: string): boolean {
  const s = v.trim();
  return s === '' || (/^\d+(\.\d+)?$/.test(s) && Number(s) >= 0);
}

/** Календарна дата YYYY-MM-DD (реальна). */
export function isIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

export const MAX_ID = 40;
export const MAX_ITEM = 200;
export const MAX_NOTES = 2000;
export const MAX_IMPORT_ENTRIES = 5000;

export function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type Level = 0 | 1 | 2 | 3; // тиша, тихо, звичайно, акцент
export type Timbre = 'click' | 'wood' | 'horn' | 'hat';
export interface Trainer { speedOn: boolean; step: number; every: number; target: number; silentOn: boolean; play: number; mute: number }
export interface MetroSettings {
  beats: number;
  sub: number; // тіків на долю: 1 чверті, 2 вісімки, 3 тріолі, 4 шістнадцяті, 5 квінтолі, 6 секстолі
  accents: Level[];
  timbre: Timbre;
  volume: number;
  subVolume: number;
  trainer: Trainer;
}

export const TIMBRES: Timbre[] = ['click', 'wood', 'horn', 'hat'];
export const SUBS = [1, 2, 3, 4, 5, 6];

export function defaultAccents(beats: number): Level[] {
  return Array.from({ length: beats }, (_, i) => (i === 0 ? 3 : 2) as Level);
}

export function defaultMetro(): MetroSettings {
  return {
    beats: 4, sub: 1, accents: defaultAccents(4), timbre: 'click', volume: 0.8, subVolume: 0.5,
    trainer: { speedOn: false, step: 5, every: 4, target: 120, silentOn: false, play: 3, mute: 1 },
  };
}

const int = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
const num01 = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d;

/** Обрізає/замінює невалідні значення на типові; не кидає винятків. */
export function sanitizeMetro(raw: unknown): MetroSettings {
  const d = defaultMetro();
  if (!raw || typeof raw !== 'object') return d;
  const o = raw as Record<string, unknown>;
  const beats = int(o.beats, 1, 12, d.beats);
  const src = Array.isArray(o.accents) ? o.accents : [];
  const fallback = defaultAccents(beats);
  const accents = fallback.map((f, i) => {
    const a = src[i];
    return (a === 0 || a === 1 || a === 2 || a === 3 ? a : f) as Level;
  });
  const t = (o.trainer && typeof o.trainer === 'object' ? o.trainer : {}) as Record<string, unknown>;
  return {
    beats,
    sub: SUBS.includes(o.sub as number) ? (o.sub as number) : d.sub,
    accents,
    timbre: TIMBRES.includes(o.timbre as Timbre) ? (o.timbre as Timbre) : d.timbre,
    volume: num01(o.volume, d.volume),
    subVolume: num01(o.subVolume, d.subVolume),
    trainer: {
      speedOn: t.speedOn === true,
      step: int(t.step, 1, 50, d.trainer.step),
      every: int(t.every, 1, 32, d.trainer.every),
      target: int(t.target, BPM_MIN, BPM_MAX, d.trainer.target),
      silentOn: t.silentOn === true,
      play: int(t.play, 1, 16, d.trainer.play),
      mute: int(t.mute, 1, 16, d.trainer.mute),
    },
  };
}

// ---------- Практика: вправи, цілі, рутини ----------
export interface Exercise { id: string; title: string; kind?: 'rudiment' | 'groove' | 'other' }
export interface Goals { minutesPerDay: number; daysPerWeek: number }
export interface RoutineBlock { exerciseId?: string; label: string; minutes: number; bpm?: number }
export interface Routine { id: string; name: string; blocks: RoutineBlock[] }
export interface PracticeSettings { sound: boolean; vibrate: boolean; wakeLock: boolean }

export const MAX_NAME = 80;
export const MAX_ROUTINES = 30;
export const MAX_BLOCKS = 30;
export const MAX_EXERCISES = 100;

export const normName = (s: string): string => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('uk');

const str = (v: unknown, max = MAX_NAME): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Українська множина: pluralUk(5, ['день','дні','днів']) → «днів». */
export function pluralUk(n: number, f: [string, string, string]): string {
  const a = Math.abs(Math.round(n));
  const m10 = a % 10;
  const m100 = a % 100;
  if (m10 === 1 && m100 !== 11) return f[0];
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return f[1];
  return f[2];
}
export const daysWord = (n: number): string => `${n} ${pluralUk(n, ['день', 'дні', 'днів'])}`;
export const minutesWord = (n: number): string => `${n} ${pluralUk(n, ['хвилина', 'хвилини', 'хвилин'])}`;

export function sanitizeExercises(raw: unknown): Exercise[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  const names = new Set<string>();
  const out: Exercise[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const id = str(o.id, 40);
    const title = str(o.title);
    if (!id || !title || ids.has(id) || names.has(normName(title))) continue;
    ids.add(id);
    names.add(normName(title));
    const kind = o.kind === 'rudiment' || o.kind === 'groove' || o.kind === 'other' ? o.kind : undefined;
    out.push(kind ? { id, title, kind } : { id, title });
    if (out.length >= MAX_EXERCISES) break;
  }
  return out;
}

export const defaultGoals = (): Goals => ({ minutesPerDay: 0, daysPerWeek: 0 });

export function sanitizeGoals(raw: unknown): Goals {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { minutesPerDay: int(o.minutesPerDay, 0, 600, 0), daysPerWeek: int(o.daysPerWeek, 0, 7, 0) };
}

export function sanitizeRoutines(raw: unknown): Routine[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  const out: Routine[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const id = str(o.id, 40);
    const name = str(o.name);
    if (!id || !name || ids.has(id)) continue;
    ids.add(id);
    const blocks: RoutineBlock[] = [];
    for (const b of Array.isArray(o.blocks) ? o.blocks : []) {
      if (!b || typeof b !== 'object') continue;
      const bo = b as Record<string, unknown>;
      const label = str(bo.label);
      if (!label) continue;
      const blk: RoutineBlock = { label, minutes: int(bo.minutes, 1, 600, 5) };
      const ex = str(bo.exerciseId, 40);
      if (ex) blk.exerciseId = ex;
      if (typeof bo.bpm === 'number' && Number.isFinite(bo.bpm)) blk.bpm = clampBpm(bo.bpm);
      blocks.push(blk);
      if (blocks.length >= MAX_BLOCKS) break;
    }
    out.push({ id, name, blocks });
    if (out.length >= MAX_ROUTINES) break;
  }
  return out;
}

export const defaultPractice = (): PracticeSettings => ({ sound: true, vibrate: false, wakeLock: true });

export function sanitizePractice(raw: unknown): PracticeSettings {
  const d = defaultPractice();
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    sound: typeof o.sound === 'boolean' ? o.sound : d.sound,
    vibrate: typeof o.vibrate === 'boolean' ? o.vibrate : d.vibrate,
    wakeLock: typeof o.wakeLock === 'boolean' ? o.wakeLock : d.wakeLock,
  };
}

/** Хвилини запису: порожнє/нечислове = 0. */
export function minutesNum(v: string): number {
  const s = v.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : 0;
}
