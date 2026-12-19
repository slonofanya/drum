import { clampBpm, TRACKS, type TrackId } from './presets';
import { storageOk } from '../state';

const KEY = 'drum:studio:v1';
export const PRESETS_KEY = 'drum:studio:presets:v1';

export type Flags = Record<TrackId, boolean>;
export interface StudioState { v: 1; presetId: string; bpm: number; ghostOn: boolean; mute: Flags; solo: Flags }

const flags = (): Flags => ({ ride: false, hat: false, snare: false, ghost: false, kick: false });
export const DEFAULT_PRESET = '2s-ghost';
export const defaults = (): StudioState => ({ v: 1, presetId: DEFAULT_PRESET, bpm: 174, ghostOn: true, mute: flags(), solo: flags() });

let ok = storageOk;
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

export function loadStudio(): StudioState {
  try {
    const raw = read(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Record<string, unknown>;
      if (p && p.v === 1 && typeof p.presetId === 'string' && typeof p.bpm === 'number' && Number.isFinite(p.bpm)) {
        return { v: 1, presetId: p.presetId.slice(0, 80), bpm: clampBpm(p.bpm), ghostOn: p.ghostOn !== false, mute: sanFlags(p.mute), solo: sanFlags(p.solo) };
      }
    }
  } catch { /* пошкоджений запис: дефолт */ }
  return defaults();
}
export const saveStudio = (s: StudioState): void => write(KEY, JSON.stringify(s));

/** Видаляє лише ключі студії; журнал і інші дані не чіпає. */
export function eraseStudio(): void {
  mem.clear();
  try { localStorage.removeItem(KEY); localStorage.removeItem(PRESETS_KEY); } catch { /* ігноруємо */ }
}
