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
