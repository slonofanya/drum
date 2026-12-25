import type { Tracks } from '../presets';

export type Band = 'kick' | 'snare' | 'hat';
export interface Onset { t: number; band: Band; s: number; open?: boolean }

/** Вхід воркера: моно PCM сегмента. */
export interface AnalyzeRequest { samples: Float32Array; sampleRate: number }

export type WorkerOut =
  | { type: 'progress'; stage: 'onsets' | 'tempo' | 'quantize'; value: number }
  | { type: 'done'; result: AnalysisResult }
  | { type: 'error'; message: string };

/** Сітка: позиція 16-ї n = phase + n * step (секунди); бар починається з n = downbeat. */
export interface Grid { phase: number; step: number; downbeat: number }

export interface AnalysisResult {
  bpm: number;
  /** 0..1 */
  confidence: number;
  /** Запропонований swing за шкалою рушія (0..60). */
  swing: number;
  grid: Grid;
  onsets: Onset[];
  bars: Tracks[];
  duration: number;
  /** Не вдалося розмістити в сітці (поза тактами, відкинуті слабкі). */
  skipped: number;
  warnings: { drift: boolean; meter: boolean };
}
