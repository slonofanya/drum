/// <reference lib="webworker" />
import { combined, envelopes, estimateSwing, estimateTempo, fitGrid, isOpenHat, pickDownbeat, pickPeaks } from './dsp';
import { buildBars } from './pattern';
import type { AnalysisResult, AnalyzeRequest, Grid, Onset, WorkerOut } from './types';

const post = (m: WorkerOut): void => (self as unknown as Worker).postMessage(m);

self.onmessage = (ev: MessageEvent<AnalyzeRequest>) => {
  try {
    const { samples, sampleRate } = ev.data;
    const duration = samples.length / sampleRate;
    const env = envelopes(samples, sampleRate, (v) => post({ type: 'progress', stage: 'onsets', value: v }), () => false);
    const raw = [...pickPeaks(env.kick, env.hop, 'kick'), ...pickPeaks(env.snare, env.hop, 'snare'), ...pickPeaks(env.hat, env.hop, 'hat')];
    if (raw.length < 4) { post({ type: 'error', message: 'Ударів не знайдено: у фрагменті майже тиша.' }); return; }
    // Нормалізація сили по смугах (медіана піків = 1).
    const onsets: Onset[] = [];
    for (const b of ['kick', 'snare', 'hat'] as const) {
      const of = raw.filter((o) => o.band === b);
      const m = [...of.map((o) => o.s)].sort((x, y) => x - y)[of.length >> 1] || 1;
      for (const o of of) onsets.push({ ...o, s: o.s / m, ...(b === 'hat' && isOpenHat(env, o.t) ? { open: true } : {}) });
    }
    onsets.sort((a, b) => a.t - b.t);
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
    const bars = buildBars(onsets, grid, duration, 0);
    const result: AnalysisResult = { bpm: Math.round(fit.bpm * 10) / 10, confidence: tempo.confidence, swing, grid, onsets, bars, duration };
    post({ type: 'done', result });
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : 'Помилка аналізу.' });
  }
};
