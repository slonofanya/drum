import type { RoutineBlock } from './validate';

/** Таймер рутини на мітках часу (стійкий до фонової вкладки): час рахується від performance.now, а не за кількістю тіків. */
export class RoutineTimer {
  index = 0;
  paused = false;
  done = false;
  /** Фактично витрачено на блок, мс. */
  spent: number[];
  private startedAt = 0;
  private base = 0; // накопичено до останнього старту, мс
  onBlock: (i: number) => void = () => {};
  onEnd: () => void = () => {};

  constructor(public blocks: RoutineBlock[]) {
    this.spent = blocks.map(() => 0);
    this.startedAt = performance.now();
  }

  elapsed(now = performance.now()): number {
    return this.base + (this.paused || this.done ? 0 : now - this.startedAt);
  }
  remaining(now = performance.now()): number {
    return Math.max(0, this.blocks[this.index].minutes * 60000 - this.elapsed(now));
  }
  pause(): void {
    if (this.paused || this.done) return;
    this.base = this.elapsed();
    this.paused = true;
  }
  resume(): void {
    if (!this.paused || this.done) return;
    this.startedAt = performance.now();
    this.paused = false;
  }
  /** Завершує поточний блок (вручну або за часом). */
  next(): void {
    if (this.done) return;
    this.spent[this.index] = Math.min(this.elapsed(), this.blocks[this.index].minutes * 60000);
    if (this.index >= this.blocks.length - 1) { this.done = true; this.onEnd(); return; }
    this.index++;
    this.base = 0;
    this.startedAt = performance.now();
    this.onBlock(this.index);
  }
  /** Викликається таймером-інтервалом; може пропустити кілька блоків, якщо вкладка була у фоні. */
  tick(): void {
    while (!this.done && !this.paused && this.remaining() <= 0) this.next();
  }
  stop(): void {
    if (this.done) return;
    this.spent[this.index] = this.elapsed();
    this.done = true;
  }
}

export const fmtClock = (ms: number): string => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
