import { clampBpm, TRACKS, type TrackId } from './presets';

const KEY = 'drum:studio:v1';
export const PRESETS_KEY = 'drum:studio:presets:v1';
export const UI_KEY = 'drum:studio:ui:v1';

export type Flags = Record<TrackId, boolean>;
export type Volumes = Record<TrackId, number>;
export interface StudioState {
  v: 1; presetId: string; bpm: number; ghostOn: boolean; mute: Flags; solo: Flags; swing: number; volumes: Volumes;
  /** Mute/solo кастомних треків за id. */
  customMute: Record<string, boolean>; customSolo: Record<string, boolean>;
}

const flags = (): Flags => ({ ride: false, hat: false, snare: false, ghost: false, kick: false });
const vols = (): Volumes => ({ ride: 1, hat: 1, snare: 1, ghost: 1, kick: 1 });
export const DEFAULT_PRESET = '2s-ghost';
export const SWING_MAX = 60;
export const defaults = (): StudioState => ({
  v: 1, presetId: DEFAULT_PRESET, bpm: 174, ghostOn: true, mute: flags(), solo: flags(), swing: 0, volumes: vols(), customMute: {}, customSolo: {},
});

function probe(): boolean {
  try { const k = 'drum:probe'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch { return false; }
}
let ok = probe();
const mem = new Map<string, string>();

export const read = (key: string): string | null => {
  if (!ok) return mem.get(key) ?? null;
  try { return localStorage.getItem(key); } catch { ok = false; return mem.get(key) ?? null; }
};
export const write = (key: string, v: string): void => {
  mem.set(key, v);
  if (!ok) return;
  try { localStorage.setItem(key, v); } catch { ok = false; }
};
export const isStorageOk = (): boolean => ok;

function sanFlags(v: unknown): Flags {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const f = flags();
  for (const t of TRACKS) f[t] = o[t] === true;
  return f;
}
function sanVols(v: unknown): Volumes {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const r = vols();
  for (const t of TRACKS) { const n = o[t]; if (typeof n === 'number' && Number.isFinite(n)) r[t] = Math.min(1, Math.max(0, n)); }
  return r;
}
function sanIds(v: unknown): Record<string, boolean> {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const r: Record<string, boolean> = {};
  for (const k of Object.keys(o).slice(0, 16)) if (/^[a-z0-9_]{1,24}$/.test(k) && o[k] === true) r[k] = true;
  return r;
}
export const clampSwing = (n: number): number => (Number.isFinite(n) ? Math.min(SWING_MAX, Math.max(0, Math.round(n))) : 0);

export function sanitizeState(p: Record<string, unknown>): StudioState | null {
  if (!p || p.v !== 1 || typeof p.presetId !== 'string' || typeof p.bpm !== 'number' || !Number.isFinite(p.bpm)) return null;
  return {
    v: 1, presetId: p.presetId.slice(0, 80), bpm: clampBpm(p.bpm), ghostOn: p.ghostOn !== false,
    mute: sanFlags(p.mute), solo: sanFlags(p.solo), swing: clampSwing(Number(p.swing ?? 0)), volumes: sanVols(p.volumes),
    customMute: sanIds(p.customMute), customSolo: sanIds(p.customSolo),
  };
}

export function loadStudio(): StudioState {
  try {
    const raw = read(KEY);
    if (raw) { const s = sanitizeState(JSON.parse(raw) as Record<string, unknown>); if (s) return s; }
  } catch { /* пошкоджений запис: дефолт */ }
  return defaults();
}
export const saveStudio = (s: StudioState): void => write(KEY, JSON.stringify(s));

/** Розгорнуті вузли навігатора (null — ще не зберігалось). */
export function loadOpen(): Set<string> | null {
  try {
    const p = JSON.parse(read(UI_KEY) ?? 'null') as { v?: number; open?: unknown } | null;
    if (p && p.v === 1 && Array.isArray(p.open)) return new Set(p.open.filter((x): x is string => typeof x === 'string').slice(0, 100));
  } catch { /* дефолт */ }
  return null;
}
export const saveOpen = (s: Set<string>): void => write(UI_KEY, JSON.stringify({ v: 1, open: [...s] }));

/** Видаляє лише ключі студії. */
export function eraseStudio(): void {
  mem.clear();
  try { for (const k of [KEY, PRESETS_KEY, UI_KEY]) localStorage.removeItem(k); } catch { /* ігноруємо */ }
}
