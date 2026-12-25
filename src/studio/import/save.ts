import { clampBpm, cloneTracks, IMPORT_CATEGORY, type ImportMeta, type Preset, type Tracks } from '../presets';
import { addMany, getUserPresets, MAX_PRESETS, newUserId } from '../userPresets';

/** «Імпорт N» — найменший вільний номер. Ім'я файлу ніколи не використовується. */
export function nextImportName(taken: Iterable<string> = getUserPresets().map((p) => p.name)): string {
  const used = new Set(taken);
  for (let i = 1; ; i++) if (!used.has(`Імпорт ${i}`)) return `Імпорт ${i}`;
}

export function makePreset(name: string, tracks: Tracks, bpm: number, meta: ImportMeta): Preset {
  return {
    id: newUserId(), name: name.trim().slice(0, 60) || nextImportName(), category: IMPORT_CATEGORY, level: null, style: 'Import',
    bpm: clampBpm(bpm), tags: ['імпорт'], tracks: cloneTracks(tracks), import: meta,
  };
}

export const roomLeft = (): number => Math.max(0, MAX_PRESETS - getUserPresets().length);

/** Зберігає пакет; назви в пакеті унікалізуються суфіксом « · такт N». Повертає збережені пресети. */
export function savePresets(items: Preset[]): Preset[] {
  const n = addMany(items);
  return items.slice(0, n);
}
