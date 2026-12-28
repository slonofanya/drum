import { cloneCustom, type CustomTrack } from './code/custom';
import { cloneTracks, type Tracks } from './presets';

export interface Snap { tracks: Tracks; custom: CustomTrack[] }
export const cloneSnap = (s: Snap): Snap => ({ tracks: cloneTracks(s.tracks), custom: cloneCustom(s.custom) });

/** Історія знімків (патерн + кастомні треки) для undo/redo (до 50 кроків). */
export class History {
  private past: Snap[] = [];
  private future: Snap[] = [];
  constructor(private limit = 50) {}
  push(t: Snap): void { this.past.push(cloneSnap(t)); if (this.past.length > this.limit) this.past.shift(); this.future = []; }
  undo(cur: Snap): Snap | null { const p = this.past.pop(); if (!p) return null; this.future.push(cloneSnap(cur)); return p; }
  redo(cur: Snap): Snap | null { const f = this.future.pop(); if (!f) return null; this.past.push(cloneSnap(cur)); return f; }
  reset(): void { this.past = []; this.future = []; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
}
