import type { Preset } from '../../../studio/presets';
import type { Lane } from '../audio/detector';

export type Verdict = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'MISS' | 'WRONG';
export type Src = 'ride' | 'hat' | 'snare' | 'ghost' | 'kick';
export interface Note {
  id: number; time: number; lane: Lane; ghost: boolean; result: { v: Verdict; dt: number } | null;
  /** Крок 0..15 у такті, номер такту від початку гри, значення клітинки (1 звичайна, 2 акцент, 3 тиха), доріжка Studio. */
  step: number; bar: number; level: number; src: Src;
}
interface Step { step: number; ghost: boolean; level: number; src: Src }

/** ride+hat → хет, ghost (і значення 3 на снейрі) → тихий снейр. Один пресет = один такт із 16 кроків. */
export function presetToStepsByLane(p: Preset): Record<Lane, Step[]> {
  const out: Record<Lane, Step[]> = { kick: [], snare: [], hat: [] };
  const t = p.tracks;
  for (let s = 0; s < 16; s++) {
    if (t.kick?.[s]) out.kick.push({ step: s, ghost: false, level: t.kick[s], src: 'kick' });
    if (t.snare?.[s]) out.snare.push({ step: s, ghost: t.snare[s] === 3, level: t.snare[s], src: 'snare' });
    else if (t.ghost?.[s]) out.snare.push({ step: s, ghost: true, level: 3, src: 'ghost' });
    if (t.ride?.[s]) out.hat.push({ step: s, ghost: false, level: t.ride[s], src: 'ride' });
    else if (t.hat?.[s]) out.hat.push({ step: s, ghost: false, level: t.hat[s], src: 'hat' });
  }
  return out;
}

export function presetUsable(p: Preset): string | null {
  const b = presetToStepsByLane(p);
  const n = b.kick.length + b.snare.length + b.hat.length;
  return n === 0 ? 'У пресеті немає нот для кіка, снейра чи хета.' : null;
}

/** null — нотний стан підтримується; інакше причина. */
export function staffSupported(p: Preset): string | null {
  if (p.custom?.length) return 'Нотний стан для цього патерна не підтримується (кастомні треки).';
  const ok = (['ride', 'hat', 'snare', 'ghost', 'kick'] as const).every((k) => (p.tracks[k]?.length ?? 16) === 16);
  return ok ? null : 'Нотний стан для цього патерна не підтримується (не 16 кроків у 4/4).';
}

export function buildChart(p: Preset, bpm: number, t0: number, bars: number): Note[] {
  const by = presetToStepsByLane(p);
  const stepDur = 60 / bpm / 4;
  const notes: Note[] = [];
  let id = 0;
  for (let b = 0; b < bars; b++) {
    for (const lane of ['kick', 'snare', 'hat'] as Lane[]) {
      for (const n of by[lane]) notes.push({ id: id++, time: t0 + (b * 16 + n.step) * stepDur, lane, ghost: n.ghost, result: null, step: n.step, bar: b, level: n.level, src: n.src });
    }
  }
  return notes.sort((a, b) => a.time - b.time);
}
