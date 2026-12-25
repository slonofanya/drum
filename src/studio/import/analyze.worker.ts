/// <reference lib="webworker" />
import { combined, detectEvents, envelopes, estimateSwing, estimateTempo, fitGrid, guessNon44, pickDownbeat, tempoDrift } from './dsp';
import { buildBarsStat } from './pattern';
import type { AnalysisResult, AnalyzeRequest, Grid, WorkerOut } from './types';

const post = (m: WorkerOut): void => (self as unknown as Worker).postMessage(m);

self.onmessage = (ev: MessageEvent<AnalyzeRequest>) => {
  try {
    const { samples, sampleRate } = ev.data;
    const duration = samples.length / sampleRate;
    const env = envelopes(samples, sampleRate, (v) => post({ type: 'progress', stage: 'onsets', value: v }), () => false);
    const onsets = detectEvents(env);
    if (onsets.length < 4) { post({ type: 'error', message: 'Ударів не знайдено: у фрагменті майже тиша.' }); return; }
    post({ type: 'progress', stage: 'tempo', value: 0 });
    const c = combined(env);
    const tempo = estimateTempo(c, env.hop);
    const fit = fitGrid(c, env.hop, tempo.bpm);
    post({ type: 'progress', stage: 'tempo', value: 1 });
    const g0 = { phase: fit.phase, step: fit.step };
    const downbeat = pickDownbeat(onsets, g0);
    const grid: Grid = { ...g0, downbeat };
    const swing = estimateSwing(onsets, grid);
    post({ type: 'progress', stage: 'quantize', value: 0 });
    const { bars, skipped } = buildBarsStat(onsets, grid, duration, 0);
    const warnings = { drift: tempoDrift(onsets, grid, duration) > 0.3, meter: guessNon44(onsets, grid) };
    const result: AnalysisResult = { bpm: Math.round(fit.bpm * 10) / 10, confidence: tempo.confidence, swing, grid, onsets, bars, duration, skipped, warnings };
    post({ type: 'done', result });
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : 'Помилка аналізу.' });
  }
};
