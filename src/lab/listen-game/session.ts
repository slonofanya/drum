import type { Preset } from '../../studio/presets';
import { createWakeLock } from '../../studio/wakelock';
import { OnsetDetector, LANE_COLOR, LANE_LABEL, type HitEvent } from './audio/detector';
import { Clock } from './audio/clock';
import { openMic, MicError, MIC_MESSAGES, type Mic } from './audio/mic';
import { buildChart, type Verdict } from './game/chart';
import { Judge } from './game/judge';
import { simulateDrummer } from './game/demo';
import { summarize, type Summary } from './game/summary';
import { DIFF, store, type Difficulty } from './storage';
import { Highway } from './ui/highway';
import { h, sgn } from './ui/dom';

export interface SessionOpts { preset: Preset; bpm: number; diff: Difficulty; bars: number; demo: boolean; backing: boolean; headphones: boolean }
export interface SessionResult { summary: Summary; best: number; newBest: boolean }

const VIB: Record<string, number[]> = { PERFECT: [10], GOOD: [8], EARLY: [15], LATE: [15], MISS: [40, 40, 40], WRONG: [60, 30, 60] };
const VTEXT: Record<Verdict, string> = { PERFECT: 'PERFECT', GOOD: 'GOOD', EARLY: 'EARLY', LATE: 'LATE', MISS: 'MISS', WRONG: 'НЕ ТОЙ БАРАБАН' };

const wake = createWakeLock(() => true);

/** Запускає гру. Повертає stop() і проміс із результатом (null — перервано/помилка). */
export function startSession(root: HTMLElement, o: SessionOpts, onError: (title: string, text: string) => void): { stop: () => void; result: Promise<SessionResult | null> } {
  let finish: (r: SessionResult | null) => void = () => {};
  const result = new Promise<SessionResult | null>((res) => { finish = res; });
  let cleanup: () => void = () => {};
  let ended = false;
  const stop = (): void => { if (!ended) { ended = true; cleanup(); finish(null); } };

  void (async () => {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    let mic: Mic | null = null;
    if (!o.demo) {
      try { mic = await openMic(ctx); } catch (e) {
        const k = e instanceof MicError ? e.kind : 'other';
        void ctx.close();
        ended = true;
        onError(MIC_MESSAGES[k].title, MIC_MESSAGES[k].text);
        finish(null);
        return;
      }
    } else if (ctx.state === 'suspended') await ctx.resume();
    if (ended) { mic?.stop(); void ctx.close(); return; }

    const tol = DIFF[o.diff].tol / 1000;
    const latency = o.demo ? 0 : (store.latency() ?? 0) / 1000;
    const beat = 60 / o.bpm;
    const start = ctx.currentTime + 0.4;
    const playT = start + 4 * beat;
    const notes = buildChart(o.preset, o.bpm, playT, o.bars);
    const judge = new Judge(notes, tol);
    const clock = new Clock(ctx);
    const endT = playT + o.bars * 4 * beat;

    // --- DOM
    const score = h('div', { class: 'lg-score' }, '0');
    const combo = h('div', { class: 'lg-combo' }, '0', h('small', {}, 'КОМБО ×1'));
    const stopBtn = h('button', { class: 'lg-btn danger', type: 'button', onclick: () => stop() }, 'Стоп');
    const micBadge = h('div', { class: 'lg-mic', role: 'status' }, h('span', { class: o.demo ? 'lg-dot demo' : 'lg-dot' }), o.demo ? 'ДЕМО' : 'Мікрофон увімкнено');
    const stage = h('div', { class: 'lg-stage' });
    const verdict = h('div', { class: 'lg-verdict', 'aria-live': 'polite' });
    const count = h('div', { class: 'lg-count', 'aria-hidden': 'true' });
    const bar = h('i'); const meter = h('div', { class: 'lg-meterbar', role: 'meter', 'aria-label': 'Рівень входу' }, bar);
    const wave = h('canvas', { class: 'lg-wave', width: 160, height: 40, 'aria-label': 'Осцилограма входу', role: 'img' });
    root.replaceChildren(h('div', { class: 'lg-game' },
      h('div', { class: 'lg-top' }, score, combo, h('div', { class: 'lg-right' }, micBadge)),
      stage,
      h('div', { class: 'lg-bottom' }, stopBtn, meter, h('div', { style: 'width:120px;flex:none' }, wave)),
    ));
    stage.append(verdict, count);
    const hw = new Highway(stage);
    // Highway додає canvas після verdict/count; піднімаємо оверлеї над ним
    stage.append(verdict, count);
    hw.bpm = o.bpm;

    // --- звук
    for (let i = 0; i < 4; i++) clock.at(start + i * beat, (t) => clock.click(t, i === 0));
    for (let b = 0; b < o.bars * 4; b++) clock.at(playT + b * beat, (t) => clock.click(t, b % 4 === 0));
    if (o.backing) for (const n of notes) clock.at(n.time, (t) => clock.backing(n.lane, t, n.ghost ? 0.4 : 1));
    clock.start();

    // --- вхід
    let level = 0;
    const sim = o.demo ? simulateDrummer(notes, tol) : [];
    let simI = 0;
    const handle = (e: HitEvent): void => {
      const rt = e.t - latency;
      if (rt < playT - 0.2) return; // до початку гри не оцінюємо
      judge.hit({ ...e, t: rt });
      level = Math.max(level, Math.min(1, e.level * 6 + 0.4));
    };
    if (mic) {
      const n = store.noise();
      const det = new OnsetDetector({ sens: store.sensitivity(), noise: n && n.path === mic.path ? n.v : null });
      mic.onFrame = (f) => {
        const e = det.push(f);
        if (!e) return;
        // ехо власного кліку/бекінгу: ~30 мс після очікуваного приходу звуку до мікрофона
        if (!o.headphones && clock.ownNear(e.t - latency, 0.005, 0.03)) return;
        handle(e);
      };
    }

    let paused = false;
    judge.onJudge = (j) => {
      const now = ctx.currentTime;
      const col = Highway.verdictColor(j.v);
      hw.flash(j.lane, j.v === 'WRONG' || j.v === 'MISS' ? '#ff3b3b' : LANE_COLOR[j.lane], now);
      if (j.v !== 'MISS') hw.pop(j.lane, j.v === 'WRONG' ? `${sgn(j.dt * 1000)} мс` : `${sgn(j.dt * 1000)}`, col, now);
      if (j.v === 'MISS') hw.pop(j.lane, 'MISS', col, now);
      try { navigator.vibrate?.(VIB[j.v]); } catch { /* vibrate недоступний */ }
      verdict.style.color = col;
      verdict.replaceChildren(VTEXT[j.v], j.v === 'MISS' ? '' : h('small', {}, `${LANE_LABEL[j.lane]} · ${sgn(j.dt * 1000)} мс${j.low ? ' · низька впевненість' : ''}`));
      verdict.dataset.at = String(now);
    };
    judge.onMarker = (m) => {
      const now = ctx.currentTime;
      const col = m.kind === 'wrong' ? '#ff3b3b' : m.kind === 'low' ? '#fb923c' : '#a9b6d0';
      hw.flash(m.lane, col, now);
      hw.pop(m.lane, m.text, col, now);
    };

    // --- пауза у фоні
    const overlay = h('div', { class: 'lg-overlay' }, h('h2', {}, 'Пауза'), h('p', { class: 'mut' }, 'Вкладку було приховано.'),
      h('button', { class: 'lg-btn primary', type: 'button', onclick: () => { void ctx.resume().then(() => { paused = false; overlay.remove(); }); } }, 'Продовжити'));
    const onVis = (): void => {
      if (document.hidden && !paused && ctx.state === 'running') { paused = true; void ctx.suspend(); stage.append(overlay); }
    };
    document.addEventListener('visibilitychange', onVis);
    const onHide = (): void => stop();
    window.addEventListener('pagehide', onHide);

    wake.acquire();
    let raf = 0;
    const g = (wave as HTMLCanvasElement).getContext('2d')!;
    const wbuf = new Float32Array(1024);
    let ph = 0;

    const end = (): void => {
      if (ended) return;
      ended = true;
      cleanup();
      judge.tick(Infinity);
      const summary = summarize(judge);
      const key = o.preset.id;
      const prev = store.best(key, o.diff);
      const newBest = !o.demo && summary.score > prev;
      if (newBest) store.setBest(key, o.diff, summary.score);
      finish({ summary, best: o.demo ? 0 : Math.max(prev, summary.score), newBest });
    };

    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const now = ctx.currentTime;
      if (!paused) {
        while (simI < sim.length && sim[simI].t <= now) { const e = sim[simI++]; handle(e); }
        judge.tick(now);
      }
      level *= 0.9;
      let lv = level;
      if (mic) { lv = Math.max(lv, mic.level()); mic.wave(wbuf); }
      else { for (let i = 0; i < wbuf.length; i++) { ph += 0.3; wbuf[i] = Math.sin(ph) * level * 0.25 * (Math.random() * 0.6 + 0.4); } }
      hw.level = lv;
      bar.style.width = `${Math.round(Math.min(1, lv) * 100)}%`;
      g.clearRect(0, 0, 160, 40);
      g.strokeStyle = '#22d3ee'; g.lineWidth = 1.5; g.beginPath();
      for (let x = 0; x < 160; x++) { const v = wbuf[Math.floor((x / 160) * wbuf.length)] * 4; const y = 20 - Math.max(-1, Math.min(1, v)) * 18; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      score.textContent = String(judge.score);
      combo.firstChild!.textContent = String(judge.combo);
      (combo.lastChild as HTMLElement).textContent = `КОМБО ×${judge.multiplier}`;
      const at = Number(verdict.dataset.at ?? -9);
      verdict.style.opacity = String(Math.max(0, 1 - (now - at) / 0.9));
      if (now < playT) count.textContent = String(Math.max(1, Math.min(4, Math.floor((now - start) / beat) + 1 || 1))); else count.textContent = '';
      hw.draw(now, notes, playT);
      if (now > endT + tol * 2 + 0.4 && judge.done) end();
    };
    raf = requestAnimationFrame(frame);

    cleanup = (): void => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      clock.stop();
      mic?.stop();
      wake.release();
      void ctx.close();
    };
  })();

  return { stop, result };
}
