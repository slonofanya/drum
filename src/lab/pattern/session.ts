import { h } from '../../dom';
import { TRACK_LABEL, type Preset, type TrackId } from '../../studio/presets';
import { createGrid, createMeter } from './grid';
import { createMic, openStream, type HitSource } from './detector';
import { createDemo, genDemoHits } from './demo';
import { match, summarize, type Expected, type MatchOut, type Summary } from './matcher';
import { Player, STEPS } from './player';
import type { Calib } from './storage';

export interface SessionCfg {
  preset: Preset; track: TrackId; bpm: number; bars: number; ghostExpect: boolean;
  headphones: boolean; demo: boolean; seed: number; calib: Calib;
}
export interface SessionResult { summary: Summary; note: string }

/** Запускає сесію; повертає DOM і функцію зупинки. Помилки мікрофона — через reject у ready. */
export function startSession(cfg: SessionCfg, finish: (r: SessionResult) => void, fail: (e: unknown) => void): { el: HTMLElement; stop(): void } {
  const { preset, track, bars, calib } = cfg;
  const grid = createGrid(), meter = createMeter();
  const state = h('span', { class: 'rec' });
  const banner = h('div', { class: 'banner' });
  const stopBtn = h('button', { class: 'btn danger', onclick: () => end('Зупинено користувачем.') }, 'Стоп');
  const el = h('div', {},
    h('section', { class: 'card topbar' }, state, stopBtn, banner), grid.el,
    h('section', { class: 'card' }, meter.el));

  const partTracks: TrackId[] = track === 'snare' && cfg.ghostExpect ? ['snare', 'ghost'] : [track];
  const backing = (['ride', 'hat', 'snare', 'ghost', 'kick'] as TrackId[]).filter((t) => !partTracks.includes(t) && !(track === 'snare' && t === 'ghost'));
  const ghostIgnore = track === 'snare' && !cfg.ghostExpect;

  let ctx: AudioContext | null = null, player: Player | null = null, src: HitSource | null = null;
  let raf = 0, over = false, exp: Expected[] = [], ignore: number[] = [], last: MatchOut = { steps: [], extras: [] };

  const tolS = calib.tolMs / 1000;
  const dur = 60 / cfg.bpm / 4;

  const compute = (now: number): MatchOut => {
    const m = match(exp, src!.hits.slice().sort((a, b) => a - b), now, tolS, ignore);
    last = m; return m;
  };

  function end(note: string): void {
    if (over) return;
    over = true; cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis);
    const now = ctx ? ctx.currentTime : 0;
    // сесія зупинена достроково → такти, що не дійшли, у звіт не входять
    const cut = Math.min(now, player ? player.tEnd : now);
    const m = compute(player && now >= player.tEnd ? now + 1 : cut - 0.12);
    player?.stop(); src?.stop(); void ctx?.close();
    const part = { steps: m.steps.filter((s) => s.status !== 'pending'), extras: m.extras.filter((e) => e.t < cut) };
    finish({ summary: summarize(part, bars), note });
  }

  const onVis = (): void => {
    if (over || !ctx) return;
    if (document.hidden) { void ctx.suspend(); banner.textContent = 'Пауза (вкладка у фоні)'; }
    else { void ctx.resume(); banner.textContent = ''; }
  };
  document.addEventListener('visibilitychange', onVis);

  const frame = (): void => {
    if (over || !ctx || !player || !src) return;
    const now = ctx.currentTime;
    src.poll(now);
    const m = compute(now);
    const g = (now - player.t0) / dur - STEPS;      // кроки від початку оцінюваної частини
    const inCount = g < 0;
    const barIdx = Math.min(bars - 1, Math.max(0, Math.floor(g / STEPS)));
    const playhead = inCount ? -1 : Math.min(15, Math.floor(g % STEPS));
    const steps = new Array<null | typeof m.steps[number]>(STEPS).fill(null);
    for (const s of m.steps) if (s.bar === barIdx) steps[s.step] = s;
    const barStart = player.tStart + barIdx * STEPS * dur;
    const extras = m.extras.filter((e) => e.t >= barStart - dur / 2 && e.t < barStart + STEPS * dur - dur / 2).map((e) => ({ frac: (e.t - barStart) / dur, flam: e.flam }));
    const cnt = Math.max(1, Math.min(4, Math.floor((now - player.t0) / (dur * 4)) + 1));
    grid.render(steps, extras, playhead, inCount ? `Відлік… ${cnt} з 4` : `Такт ${barIdx + 1} з ${bars} · ${preset.name}`);
    const s = summarize(m, bars);
    const tS = player.tStart;
    grid.strip(s.perBar.map((p, b) => (now > tS + (b + 1) * STEPS * dur + 0.12 ? p : null)), inCount ? -1 : barIdx);
    meter.draw(src);
    if (now > player.tEnd + 0.2) { end('Цикл завершено.'); return; }
    raf = requestAnimationFrame(frame);
  };

  void (async () => {
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      await ctx.resume();
      let stream: MediaStream | null = null;
      if (!cfg.demo) stream = await openStream();
      player = new Player({ ctx, bpm: cfg.bpm, tracks: preset.tracks, bars, backing, onEnd() { /* кінець визначає frame() */ } });
      const stepOf = (b: number, s: number): number => player!.tStart + (b * STEPS + s) * dur;
      for (let b = 0; b < bars; b++) for (let s = 0; s < STEPS; s++) {
        if (partTracks.some((t) => preset.tracks[t][s])) exp.push({ t: stepOf(b, s), bar: b, step: s });
        if (ghostIgnore && preset.tracks.ghost[s]) ignore.push(stepOf(b, s));
      }
      if (cfg.demo) src = createDemo(genDemoHits(exp.map((e) => e.t), dur, cfg.seed));
      else src = createMic(ctx, stream!, {
        offsetMs: calib.offsetMs, noiseRms: calib.noiseRms, sens: calib.sens, headphones: cfg.headphones,
        own: () => player!.own, minGapS: Math.min(0.05, 0.4 * dur),
      });
      state.className = 'rec on';
      state.textContent = cfg.demo ? 'ДЕМО · мікрофон не використовується' : '🎤 Мікрофон увімкнено';
      banner.textContent = `Грає бекінг без доріжки: ${TRACK_LABEL[track]}`;
      player.start();
      raf = requestAnimationFrame(frame);
    } catch (e) { over = true; void ctx?.close(); fail(e); }
  })();

  return { el, stop() { if (!over) { over = true; cancelAnimationFrame(raf); player?.stop(); src?.stop(); void ctx?.close(); } document.removeEventListener('visibilitychange', onVis); void last; } };
}
