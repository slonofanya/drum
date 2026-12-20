import { h } from '../dom';
import { clampBpm } from './presets';
import { sanitizeState, type StudioState } from './store';
import { addMany, getUserPresets, MAX_PRESETS, newUserId, sanitizePreset } from './userPresets';

const MAX_FILE = 1024 * 1024;

export const exportFileName = (): string => `drum-studio-${new Date().toISOString().slice(0, 10)}.json`;

export function exportJson(st: StudioState): string {
  const { bpm, swing, ghostOn, mute, solo, volumes, customMute, customSolo } = st;
  return JSON.stringify({ app: 'drum-studio', v: 1, presets: getUserPresets(), settings: { bpm, swing, ghostOn, mute, solo, volumes, customMute, customSolo } }, null, 2);
}

export function download(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ImportPlan { fresh: Preset[]; skipped: number; settings: StudioState | null }
type Preset = import('./presets').Preset;

/** Розбір файлу без змін стану; кидає Error із зрозумілим текстом. */
export function parseImport(text: string, size: number): ImportPlan {
  if (size > MAX_FILE) throw new Error('Файл більший за 1 МБ.');
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('Це не JSON-файл.'); }
  const o = data as { app?: unknown; v?: unknown; presets?: unknown; settings?: unknown };
  if (!o || typeof o !== 'object' || o.v !== 1 || !Array.isArray(o.presets)) throw new Error('Невідомий формат файлу.');
  const have = new Set(getUserPresets().map((p) => p.id));
  const fresh: Preset[] = [];
  let skipped = 0;
  for (const raw of o.presets.slice(0, MAX_PRESETS)) {
    const p = sanitizePreset(raw);
    if (!p) { skipped++; continue; }
    if (have.has(p.id)) p.id = newUserId(); // дублікат id: новий id
    have.add(p.id);
    fresh.push(p);
  }
  if (o.presets.length > MAX_PRESETS) skipped += o.presets.length - MAX_PRESETS;
  let settings: StudioState | null = null;
  if (o.settings && typeof o.settings === 'object') {
    const s = o.settings as Record<string, unknown>;
    settings = sanitizeState({ ...s, v: 1, presetId: 'x', bpm: typeof s.bpm === 'number' ? clampBpm(s.bpm) : 174 });
  }
  return { fresh, skipped, settings };
}
export const applyImport = (plan: ImportPlan): number => addMany(plan.fresh);
