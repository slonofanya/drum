import { clampBpm, TRACKS, type Level, type Preset, type Tracks } from './presets';
import { PRESETS_KEY, read, write } from './store';

export const MAX_PRESETS = 200;
const MAX_FILE = 1024 * 1024;
const LEVELS: (Level | null)[] = ['beginner', 'intermediate', 'advanced', null];

const str = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/** Сувора перевірка одного пресета; повертає null, якщо запис некоректний. */
export function sanitizePreset(v: unknown): Preset | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = str(o.id, 60);
  const name = str(o.name, 60);
  if (!id.startsWith('u:') || !name) return null;
  const t = o.tracks as Record<string, unknown> | undefined;
  if (!t || typeof t !== 'object') return null;
  const tracks = {} as Tracks;
  for (const k of TRACKS) {
    const a = t[k];
    if (!Array.isArray(a) || a.length !== 16 || !a.every((x) => x === 0 || x === 1)) return null;
    tracks[k] = a as number[];
  }
  const level = LEVELS.includes(o.level as Level | null) ? (o.level as Level | null) : null;
  const tags = Array.isArray(o.tags) ? o.tags.map((x) => str(x, 30)).filter(Boolean).slice(0, 10) : [];
  const sticking = str(o.sticking, 60);
  return {
    id, name, category: 'Мої пресети', level, style: str(o.style, 30) || 'Custom',
    bpm: typeof o.bpm === 'number' && Number.isFinite(o.bpm) ? clampBpm(o.bpm) : 120, tags, ...(sticking ? { sticking } : {}), tracks,
  };
}

let list: Preset[] | null = null;

export function getUserPresets(): Preset[] {
  if (list) return list;
  list = [];
  try {
    const raw = read(PRESETS_KEY);
    const p = raw ? (JSON.parse(raw) as { v?: number; presets?: unknown[] }) : null;
    if (p && p.v === 1 && Array.isArray(p.presets)) {
      list = p.presets.slice(0, MAX_PRESETS).map(sanitizePreset).filter((x): x is Preset => !!x);
    }
  } catch { /* пошкоджено: порожній список */ }
  return list;
}
export const resetUserCache = (): void => { list = null; };

function persist(): void { write(PRESETS_KEY, JSON.stringify({ v: 1, presets: getUserPresets() })); }

export const newUserId = (): string => `u:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function addUserPreset(p: Preset): boolean {
  const l = getUserPresets();
  if (l.length >= MAX_PRESETS) return false;
  l.push(p);
  persist();
  return true;
}
export function renameUserPreset(id: string, name: string): void {
  const p = getUserPresets().find((x) => x.id === id);
  const n = name.trim().slice(0, 60);
  if (p && n) { p.name = n; persist(); }
}
export function deleteUserPreset(id: string): void {
  list = getUserPresets().filter((x) => x.id !== id);
  persist();
}

export function exportJson(): string {
  return JSON.stringify({ v: 1, exportedAt: new Date().toISOString(), presets: getUserPresets() }, null, 2);
}
export const exportFileName = (): string => `drum-studio-presets-${new Date().toISOString().slice(0, 10)}.json`;

export interface ImportPlan { fresh: Preset[]; skipped: number }

/** Розбір файлу без змін стану; кидає Error із зрозумілим текстом. */
export function parseImport(text: string, size: number): ImportPlan {
  if (size > MAX_FILE) throw new Error('Файл більший за 1 МБ.');
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('Це не JSON-файл.'); }
  const o = data as { v?: unknown; presets?: unknown };
  if (!o || typeof o !== 'object' || o.v !== 1 || !Array.isArray(o.presets)) throw new Error('Невідомий формат файлу.');
  const have = new Set(getUserPresets().map((p) => p.id));
  const fresh: Preset[] = [];
  let skipped = 0;
  for (const raw of o.presets.slice(0, MAX_PRESETS)) {
    const p = sanitizePreset(raw);
    if (!p || have.has(p.id)) { skipped++; continue; }
    have.add(p.id);
    fresh.push(p);
  }
  if (o.presets.length > MAX_PRESETS) skipped += o.presets.length - MAX_PRESETS;
  return { fresh, skipped };
}
export function applyImport(plan: ImportPlan): number {
  const room = MAX_PRESETS - getUserPresets().length;
  const add = plan.fresh.slice(0, Math.max(0, room));
  getUserPresets().push(...add);
  persist();
  return add.length;
}
