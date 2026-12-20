/** Кастомні Strudel-треки: звуки поза нашими п'ятьма доріжками. Модель без залежностей від presets. */
export interface CustomTrack {
  id: string;
  sound: string;
  variant?: number;
  gain: number;
  steps: number[];
}

export const MAX_CUSTOM = 8;
export const SOUND_RE = /^[a-z][a-z0-9_]{0,23}$/;
/** Вбудовані синтезатори superdough — працюють без мережі. */
export const SYNTHS = ['triangle', 'tri', 'square', 'sqr', 'sawtooth', 'saw', 'sine', 'supersaw', 'white', 'pink', 'brown', 'crackle', 'zzfx'];
export const isSynth = (s: string): boolean => SYNTHS.includes(s);
export const sampleBased = (s: string): boolean => !isSynth(s);
export const clampGain = (g: number): number => (Number.isFinite(g) ? Math.min(2, Math.max(0, Math.round(g * 100) / 100)) : 1);

export const cloneCustom = (c: CustomTrack[]): CustomTrack[] => c.map((t) => ({ ...t, steps: [...t.steps] }));

/** Повна назва для UI: `cp:2`. */
export const customName = (t: CustomTrack): string => (t.variant ? `${t.sound}:${t.variant}` : t.sound);

export function nextId(used: Iterable<string>): string {
  const u = new Set(used);
  for (let i = 1; ; i++) if (!u.has(`c${i}`)) return `c${i}`;
}

/** Сувора перевірка списку; погані треки відкидаються. */
export function sanitizeCustom(v: unknown): CustomTrack[] {
  if (!Array.isArray(v)) return [];
  const out: CustomTrack[] = [];
  const ids = new Set<string>();
  for (const x of v) {
    if (out.length >= MAX_CUSTOM) break;
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    if (typeof o.id !== 'string' || !/^[a-z0-9_]{1,24}$/.test(o.id) || ids.has(o.id)) continue;
    if (typeof o.sound !== 'string' || !SOUND_RE.test(o.sound)) continue;
    if (!Array.isArray(o.steps) || o.steps.length !== 16 || !o.steps.every((s) => s === 0 || s === 1)) continue;
    const variant = typeof o.variant === 'number' && Number.isInteger(o.variant) && o.variant > 0 && o.variant < 1000 ? o.variant : undefined;
    ids.add(o.id);
    out.push({ id: o.id, sound: o.sound, ...(variant ? { variant } : {}), gain: clampGain(typeof o.gain === 'number' ? o.gain : 1), steps: o.steps as number[] });
  }
  return out;
}
