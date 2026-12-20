import { clampBpm, TRACKS, type TrackId, type Tracks } from '../presets';
import { customName, type CustomTrack } from './custom';

/** Звук і коментар нашої доріжки. */
export const OUR_SOUND: Record<TrackId, string> = { ride: 'oh', hat: 'hh', snare: 'sd', ghost: 'sd', kick: 'bd' };
const NOTE: Record<TrackId, string> = { ride: 'ride / open hat', hat: 'closed hat', snare: 'snare', ghost: 'ghost snare', kick: 'kick' };
/**
 * Gain за рівнем клітинки (1 звичайна, 2 акцент, 3 тиха). Ghost живе в діапазоні ≤0.5,
 * тому «тиха» основна snare = 0.7, щоб парсер не сплутав її з ghost.
 */
export const LEVEL_GAIN: Record<TrackId, [number, number, number]> = {
  ride: [1, 1.3, 0.35], hat: [1, 1.3, 0.35], kick: [1, 1.3, 0.35], snare: [1, 1.3, 0.7], ghost: [0.35, 0.45, 0.2],
};

export const fmt = (n: number): string => String(Math.round(n * 100) / 100);

function rowText(sound: string, on: (i: number) => boolean): string {
  const idx = Array.from({ length: 16 }, (_, i) => i).filter(on);
  if (idx.length === 16) return `${sound}*16`;
  if (!idx.length) return '~';
  return Array.from({ length: 16 }, (_, i) => (on(i) ? sound : '~')).join(' ');
}

/** Код Strudel для поточного патерну: наші 5 у фіксованому порядку, далі кастомні. */
export function serialize(tracks: Tracks, custom: CustomTrack[], bpm: number): string {
  const lines: { code: string; note: string }[] = [];
  for (const t of TRACKS) {
    const parts: string[] = [];
    for (const lvl of [1, 2, 3]) {
      if (!tracks[t].some((v) => v === lvl)) continue;
      const g = LEVEL_GAIN[t][lvl - 1];
      const base = `s("${rowText(OUR_SOUND[t], (i) => tracks[t][i] === lvl)}")`;
      parts.push(g === 1 ? base : `${base}.gain(${fmt(g)})`);
    }
    if (!parts.length) parts.push('s("~")');
    parts.forEach((code, k) => lines.push({ code, note: k === 0 ? NOTE[t] : `${NOTE[t]} (рівень ${k + 1})` }));
  }
  for (const c of custom) {
    const sound = customName(c);
    const empty = !c.steps.some(Boolean);
    const text = empty ? `${sound}*0` : rowText(sound, (i) => !!c.steps[i]);
    lines.push({ code: `s("${text}")${c.gain !== 1 ? `.gain(${fmt(c.gain)})` : ''}`, note: 'Strudel' });
  }
  const body = lines.map((l, i) => `  ${l.code}${i < lines.length - 1 ? ',' : ' '} // ${l.note}`).join('\n');
  return `// DnB Drum Studio\nsetcps(${clampBpm(bpm)}/60/4)\nstack(\n${body}\n)\n`;
}
