import { section } from './content';
import {
  clampBpm, defaultGoals, defaultPractice, sanitizeExercises, sanitizeGoals, sanitizeMetro, sanitizePractice, sanitizeRoutines,
  type Exercise, type Goals, type MetroSettings, type PracticeSettings, type Routine,
} from './validate';
import { SEED_EXERCISES } from './practice';

export interface Song { id: string; title: string; artist: string; bpm: string | number; status: string; notes: string }
export interface Material { id: string; name: string; type: string; link: string; notes: string }
export interface DiaryEntry { id: string; date: string; item: string; bpm: string; minutes: string; notes: string; exerciseId?: string }
export interface State {
  v: 1;
  songs: Song[];
  materials: Material[];
  diary: DiaryEntry[];
  metroBpm?: number;
  metro?: MetroSettings;
  exercises?: Exercise[];
  goals?: Goals;
  routines?: Routine[];
  practice?: PracticeSettings;
}

const KEY = 'drum:v1';
const STUDIO_KEY = 'drum:studio:v1';
const STUDIO_PRESETS_KEY = 'drum:studio:presets:v1';
let memory: string | null = null;
export let storageOk = probe();

function probe(): boolean {
  try {
    const k = 'drum:probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function defaults(): State {
  const t = section('songs').blocks.find((b) => b.type === 'table');
  const rows = t && t.type === 'table' ? t.rows : [];
  return {
    v: 1,
    songs: rows.map((r) => ({ id: newId(), title: r[0], artist: r[1], bpm: r[2].replace(/\\/g, ''), status: r[3], notes: r[4] })),
    materials: [],
    diary: [],
  };
}

function valid(s: unknown): s is State {
  const o = s as State;
  return !!o && typeof o === 'object' && o.v === 1 &&
    Array.isArray(o.songs) && Array.isArray(o.materials) && Array.isArray(o.diary);
}

function load(): State {
  try {
    const raw = storageOk ? localStorage.getItem(KEY) : memory;
    if (raw) {
      const p = JSON.parse(raw);
      if (valid(p)) {
        delete (p as unknown as Record<string, unknown>).lessons; // застаріле поле
        for (const song of p.songs) { delete (song as unknown as Record<string, unknown>).pattern; delete (song as unknown as Record<string, unknown>).playerBpm; }
        if (p.exercises !== undefined) p.exercises = sanitizeExercises(p.exercises);
        if (p.goals !== undefined) p.goals = sanitizeGoals(p.goals);
        if (p.routines !== undefined) p.routines = sanitizeRoutines(p.routines);
        if (p.practice !== undefined) p.practice = sanitizePractice(p.practice);
        return p;
      }
    }
  } catch {
    /* пошкоджені дані: починаємо з нуля */
  }
  return defaults();
}

let state = load();
const subs = new Set<() => void>();

export const getState = (): State => state;
export const subscribe = (fn: () => void): void => { subs.add(fn); };

function persist(): boolean {
  const raw = JSON.stringify(state);
  memory = raw;
  if (storageOk) {
    try {
      localStorage.setItem(KEY, raw);
    } catch {
      storageOk = false;
    }
  }
  return storageOk;
}

/** Повертає false, якщо запис у сховище не вдався (дані лишаються в пам'яті). */
export function update(fn: (s: State) => void): boolean {
  fn(state);
  const ok = persist();
  subs.forEach((f) => f());
  return ok;
}

// Перше завантаження: зберегти seed одразу.
if (storageOk && !localStorage.getItem(KEY)) update(() => {});

export function getMetroBpm(): number {
  const n = state.metroBpm;
  return typeof n === 'number' && Number.isFinite(n) ? clampBpm(n) : 80;
}

/** Тихе збереження: без повідомлення підписникам, щоб зміна темпу не перемальовувала таблиці щоденника й пісень. */
export function saveMetroBpm(n: number): void {
  state.metroBpm = n;
  persist();
}

export const getMetroSettings = (): MetroSettings => sanitizeMetro(state.metro);

export function saveMetroSettings(m: MetroSettings): void {
  state.metro = m;
  persist();
}

export const getExercises = (): Exercise[] => (state.exercises ? state.exercises : SEED_EXERCISES);
export const getGoals = (): Goals => state.goals ?? defaultGoals();
export const getRoutines = (): Routine[] => state.routines ?? [];
export const getPractice = (): PracticeSettings => state.practice ?? defaultPractice();

/** Тихе збереження налаштувань таймера. */
export function savePractice(p: PracticeSettings): void {
  state.practice = p;
  persist();
}

/** Повне стирання: ключ сховища, пам'ять-запасний варіант, початкові дані. */
export function resetAll(): void {
  memory = null;
  if (storageOk) {
    try { localStorage.removeItem(STUDIO_KEY); localStorage.removeItem(STUDIO_PRESETS_KEY); } catch { /* ігноруємо */ }
    try { localStorage.removeItem(KEY); } catch { /* ігноруємо */ }
  }
  state = defaults();
  persist();
  subs.forEach((f) => f());
}
