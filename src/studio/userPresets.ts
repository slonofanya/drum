import { clampBpm, cloneTracks, IMPORT_CATEGORY, TRACKS, USER_CATEGORY, type ImportMeta, type Level, type Preset, type Tracks } from './presets';
import { cloneCustom, sanitizeCustom, type CustomTrack } from './code/custom';
import { PRESETS_KEY, read, write } from './store';
import { deletedPreset } from '../sync/signal';

export const MAX_PRESETS = 200;
const LEVELS: (Level | null)[] = ['beginner', 'intermediate', 'advanced', null];

const str = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '');

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

/** Сувора перевірка метаданих імпорту; некоректні відкидаються цілком. */
function sanitizeImport(v: unknown): ImportMeta | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o.method !== 'dsp' && o.method !== 'ai' && o.method !== 'demucs') return null;
  const bpm = num(o.bpm, 20, 400), confidence = num(o.confidence, 0, 1), swing = num(o.swing, 0, 100);
  const bars = num(o.bars, 0, 4000), bar = num(o.bar, 0, 4000), skipped = num(o.skipped, 0, 100000);
  if (bpm === null || confidence === null || swing === null || bars === null || bar === null || skipped === null) return null;
  return { method: o.method, bpm: Math.round(bpm * 10) / 10, confidence: Math.round(confidence * 100) / 100, swing: Math.round(swing), bars: Math.round(bars), bar: Math.round(bar), skipped: Math.round(skipped) };
}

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
    if (!Array.isArray(a) || a.length !== 16 || !a.every((x) => Number.isInteger(x) && x >= 0 && x <= 3)) return null;
    tracks[k] = a as number[];
  }
  const level = LEVELS.includes(o.level as Level | null) ? (o.level as Level | null) : null;
  const tags = Array.isArray(o.tags) ? o.tags.map((x) => str(x, 30)).filter(Boolean).slice(0, 10) : [];
  const sticking = str(o.sticking, 60);
  const custom = sanitizeCustom(o.custom);
  const imp = sanitizeImport(o.import);
  const category = o.category === IMPORT_CATEGORY ? IMPORT_CATEGORY : USER_CATEGORY;
  return {
    id, name, category, level, style: str(o.style, 30) || 'Custom',
    bpm: typeof o.bpm === 'number' && Number.isFinite(o.bpm) ? clampBpm(o.bpm) : 120, tags, ...(sticking ? { sticking } : {}), tracks,
    ...(custom.length ? { custom } : {}), ...(imp ? { import: imp } : {}),
  };
}

/** Сховище користувацьких пресетів (localStorage; з базою синхронізує src/sync/). */
export interface PresetStorage { load(): string | null; save(json: string): void }
export const localPresetStorage: PresetStorage = { load: () => read(PRESETS_KEY), save: (j) => write(PRESETS_KEY, j) };
let storage: PresetStorage = localPresetStorage;
export const setPresetStorage = (s: PresetStorage): void => { storage = s; list = null; };

let list: Preset[] | null = null;

export function getUserPresets(): Preset[] {
  if (list) return list;
  list = [];
  try {
    const raw = storage.load();
    const p = raw ? (JSON.parse(raw) as { v?: number; presets?: unknown[] }) : null;
    if (p && p.v === 1 && Array.isArray(p.presets)) {
      list = p.presets.slice(0, MAX_PRESETS).map(sanitizePreset).filter((x): x is Preset => !!x);
    }
  } catch { /* пошкоджено: порожній список */ }
  return list;
}
export const persistNow = persist;
export const resetUserCache = (): void => { list = null; };

function persist(): void { storage.save(JSON.stringify({ v: 1, presets: getUserPresets() })); }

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
export function updateUserTracks(id: string, tracks: Tracks, bpm: number, custom: CustomTrack[] = []): boolean {
  const p = getUserPresets().find((x) => x.id === id);
  if (!p) return false;
  p.tracks = cloneTracks(tracks); p.bpm = clampBpm(bpm);
  if (custom.length) p.custom = cloneCustom(custom); else delete p.custom;
  persist();
  return true;
}
export function duplicateUserPreset(src: Preset): Preset | null {
  const p: Preset = { ...src, id: newUserId(), name: `${src.name} (копія)`.slice(0, 60), category: src.category === IMPORT_CATEGORY ? IMPORT_CATEGORY : USER_CATEGORY, tags: [...src.tags], tracks: cloneTracks(src.tracks), ...(src.custom?.length ? { custom: cloneCustom(src.custom) } : {}) };
  return addUserPreset(p) ? p : null;
}
export function deleteUserPreset(id: string): void {
  list = getUserPresets().filter((x) => x.id !== id);
  deletedPreset(id);
  persist();
}

/** Додає пресети пакетом; повертає, скільки реально додано (ліміт MAX_PRESETS). */
export function addMany(items: Preset[]): number {
  const room = MAX_PRESETS - getUserPresets().length;
  const add = items.slice(0, Math.max(0, room));
  getUserPresets().push(...add);
  persist();
  return add.length;
}
