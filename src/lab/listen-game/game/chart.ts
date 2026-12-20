import type { Preset } from '../../../studio/presets';
import type { Lane } from '../audio/detector';

export type Verdict = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'MISS' | 'WRONG';
export interface Note { id: number; time: number; lane: Lane; ghost: boolean; result: { v: Verdict; dt: number } | null }

/** ride+hat → хет, ghost → тихий снейр, snare → снейр, kick → кік. Один пресет = один такт із 16 кроків. */
export function presetToStepsByLane(p: Preset): Record<Lane, { step: number; ghost: boolean }[]> {
  const out: Record<Lane, { step: number; ghost: boolean }[]> = { kick: [], snare: [], hat: [] };
  const t = p.tracks;
  for (let s = 0; s < 16; s++) {
    if (t.kick?.[s]) out.kick.push({ step: s, ghost: false });
    if (t.snare?.[s]) out.snare.push({ step: s, ghost: false });
    else if (t.ghost?.[s]) out.snare.push({ step: s, ghost: true });
    if (t.hat?.[s] || t.ride?.[s]) out.hat.push({ step: s, ghost: false });
  }
  return out;
}

export function presetUsable(p: Preset): string | null {
  const b = presetToStepsByLane(p);
  const n = b.kick.length + b.snare.length + b.hat.length;
  return n === 0 ? 'У пресеті немає нот для кіка, снейра чи хета.' : null;
}

export function buildChart(p: Preset, bpm: number, t0: number, bars: number): Note[] {
  const by = presetToStepsByLane(p);
  const stepDur = 60 / bpm / 4;
  const notes: Note[] = [];
  let id = 0;
  for (let b = 0; b < bars; b++) {
    for (const lane of ['kick', 'snare', 'hat'] as Lane[]) {
      for (const n of by[lane]) notes.push({ id: id++, time: t0 + (b * 16 + n.step) * stepDur, lane, ghost: n.ghost, result: null });
    }
  }
  return notes.sort((a, b) => a.time - b.time);
}
