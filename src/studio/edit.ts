import { cloneTracks, TRACKS, type Tracks } from './presets';

/** Історія знімків Tracks для undo/redo (до 50 кроків). */
export class History {
  private past: Tracks[] = [];
  private future: Tracks[] = [];
  constructor(private limit = 50) {}
  push(t: Tracks): void { this.past.push(cloneTracks(t)); if (this.past.length > this.limit) this.past.shift(); this.future = []; }
  undo(cur: Tracks): Tracks | null { const p = this.past.pop(); if (!p) return null; this.future.push(cloneTracks(cur)); return p; }
  redo(cur: Tracks): Tracks | null { const f = this.future.pop(); if (!f) return null; this.past.push(cloneTracks(cur)); return f; }
  reset(): void { this.past = []; this.future = []; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
}

/** Циклічний зсув усіх доріжок на d кроків. */
export function shift(t: Tracks, d: number): Tracks {
  const out = cloneTracks(t);
  for (const k of TRACKS) out[k] = t[k].map((_, i) => t[k][(i - d + 16 * 4) % 16]);
  return out;
}

/** Рандомізація з простими правилами: kick на 1, snare на 2 і 4, ride/hat по 8-х, ghost між ними. */
export function randomize(density = 0.5): Tracks {
  const r = (p: number) => (Math.random() < p ? 1 : 0);
  const mk = (f: (i: number) => number) => Array.from({ length: 16 }, (_, i) => f(i));
  const snare = mk((i) => (i === 4 || i === 12 ? 1 : 0));
  return {
    ride: mk(() => 0),
    hat: mk((i) => (i % 2 === 0 ? 1 : r(density * 0.3))),
    snare,
    ghost: mk((i) => (snare[i] || i % 2 === 0 ? 0 : r(density * 0.35))),
    kick: mk((i) => (i === 0 ? 1 : snare[i] ? 0 : r(i % 4 === 2 ? density * 0.5 : density * 0.15))),
  };
}
