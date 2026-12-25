import type { Preset } from '../../studio/presets';
import { createWakeLock } from '../../studio/wakelock';
import { OnsetDetector, LANES, LANE_COLOR, LANE_LABEL, type HitEvent, type Lane } from './audio/detector';
import { Clock } from './audio/clock';
import { openMic, MicError, MIC_MESSAGES, type Mic } from './audio/mic';
import { buildChart, staffSupported, type Verdict } from './game/chart';
import { Judge } from './game/judge';
import { simulateDrummer } from './game/demo';
import { summarize, type Summary } from './game/summary';
import { DIFF, store, type Difficulty } from './storage';
import { Highway } from './ui/highway';
import { Staff, type MarkKind } from './ui/staff';
import { h, sgn } from './ui/dom';

export type ViewMode = 'highway' | 'staff';
export interface SessionOpts {
  preset: Preset; bpm: number; tempoPct: number; diff: Difficulty; bars: number; demo: boolean; backing: boolean; headphones: boolean;
  mode: 'play' | 'watch'; view: ViewMode; haptics: boolean;
}
export interface SessionResult { summary: Summary; best: number; newBest: boolean }

const VIB: Partial<Record<Verdict, number>> = { PERFECT: 10, GOOD: 10, MISS: 25, WRONG: 25 };
const VTEXT: Record<Verdict, string> = { PERFECT: 'PERFECT', GOOD: 'GOOD', EARLY: 'EARLY', LATE: 'LATE', MISS: 'MISS', WRONG: 'НЕ ТОЙ БАРАБАН' };
const KEYS: Record<string, Lane> = { KeyK: 'kick', KeyS: 'snare', KeyH: 'hat' };
const MARK: Record<Verdict, MarkKind> = { PERFECT: 'good', GOOD: 'good', EARLY: 'warn', LATE: 'warn', MISS: 'bad', WRONG: 'bad' };

const wake = createWakeLock(() => true);

/** Запускає гру/перегляд. Повертає stop() і проміс із результатом (null — перервано/перегляд). */
export function startSession(root: HTMLElement, o: SessionOpts, onError: (title: string, text: string) => void): { stop: () => void; result: Promise<SessionResult | null> } {
  let finish: (r: SessionResult | null) => void = () => {};
  const result = new Promise<SessionResult | null>((res) => { finish = res; });
  let cleanup: () => void = () => {};
  let ended = false;
  const stop = (): void => { if (!ended) { ended = true; cleanup(); finish(null); } };

  void (async () => {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const watch = o.mode === 'watch';
    if (ctx.state === 'suspended') await ctx.resume();
    if (ended) { void ctx.close(); return; }

    const bpm = Math.round((o.bpm * o.tempoPct) / 10) / 10;
    const tol = DIFF[o.diff].tol / 1000;
    const latency = o.demo ? 0 : (store.latency() ?? 0) / 1000;
    const beat = 60 / bpm;
    const start = ctx.currentTime + 0.4;
    const playT = start + 4 * beat;
    const notes = buildChart(o.preset, bpm, playT, o.bars);
    const judge = new Judge(notes, tol);
    const clock = new Clock(ctx);
    const endT = playT + o.bars * 4 * beat;
    const staffBad = staffSupported(o.preset);
    let view: ViewMode = staffBad ? 'highway' : o.view;
    let mic: Mic | null = null;
    let judging = !watch;
    let paused = false;

    // --- DOM
    const score = h('div', { class: 'lg-score' }, '0');
    const acc = h('small', {}, '— %');
    const combo = h('div', { class: 'lg-combo' }, '0', h('small', {}, 'КОМБО ×1'));
    const seg = h('div', { class: 'lg-seg2', role: 'group', 'aria-label': 'Вигляд' });
    const vbtn = (v: ViewMode, label: string): HTMLButtonElement => h('button', { class: 'lg-btn sm', type: 'button', disabled: v === 'staff' && !!staffBad, title: v === 'staff' && staffBad ? staffBad : '', onclick: () => setView(v) }, label);
    const bHw = vbtn('highway', 'Хайвей'), bSt = vbtn('staff', 'Нотний стан');
    seg.append(bHw, bSt);
    const pauseBtn = h('button', { class: 'lg-btn sm', type: 'button', onclick: () => (paused ? resume() : pause()) }, 'Пауза');
    const micBadge = h('div', { class: 'lg-mic', role: 'status' });
    const stopBtn = h('button', { class: 'lg-btn danger', type: 'button', onclick: () => stop() }, 'Стоп');
    const micBtn = h('button', { class: 'lg-btn', type: 'button', onclick: () => { void attachMic(); } }, 'Увімкнути мікрофон');
    const banner = h('div', { class: 'lg-banner', role: 'status' });
    const stage = h('div', { class: 'lg-stage' });
    const verdict = h('div', { class: 'lg-verdict', 'aria-live': 'polite' });
    const count = h('div', { class: 'lg-count', 'aria-hidden': 'true' });
    const bar = h('i'); const meter = h('div', { class: 'lg-meterbar', role: 'meter', 'aria-label': 'Рівень входу' }, bar);
    const wave = h('canvas', { class: 'lg-wave', width: 160, height: 40, 'aria-label': 'Осцилограма входу', role: 'img' });
    const pads = h('div', { class: 'lg-pads' }, ...LANES.map((l) => h('button', {
      class: 'lg-pad', type: 'button', style: `--c:${LANE_COLOR[l]}`, 'aria-label': `${LANE_LABEL[l]} (клавіша ${l === 'kick' ? 'K' : l === 'snare' ? 'S' : 'H'})`,
      onpointerdown: (e: Event) => { e.preventDefault(); tap(l); },
    }, LANE_LABEL[l], h('small', {}, l === 'kick' ? 'K' : l === 'snare' ? 'S' : 'H'))));
    root.replaceChildren(h('div', { class: 'lg-game' },
      h('div', { class: 'lg-top' }, h('div', {}, score, acc), combo, h('div', { class: 'lg-right' }, seg, pauseBtn)),
      banner, stage, pads,
      h('div', { class: 'lg-bottom' }, stopBtn, watch && micBtn, micBadge, meter, h('div', { style: 'width:100px;flex:none' }, wave)),
    ));
    const hw = new Highway(stage);
    hw.bpm = bpm; hw.tol = tol;
    const staff = staffBad ? null : new Staff(stage, o.preset);
    staff?.setTiming(playT, bpm, o.bars);
    stage.append(verdict, count);
    if (staffBad) { banner.textContent = staffBad; banner.classList.add('on'); }
    function setView(v: ViewMode): void {
      if (v === 'staff' && !staff) return;
      view = v;
      hw.el.style.display = v === 'highway' ? '' : 'none';
      if (staff) staff.root.style.display = v === 'staff' ? '' : 'none';
      stage.dataset.view = v;
      bHw.setAttribute('aria-pressed', String(v === 'highway'));
      bSt.setAttribute('aria-pressed', String(v === 'staff'));
      if (!o.demo) store.setView(v);
    }
    setView(view);
    const setBadge = (text: string, cls = ''): void => { micBadge.replaceChildren(h('span', { class: `lg-dot ${cls}` }), text); };
    setBadge(o.demo ? 'ДЕМО' : watch ? 'Без мікрофона' : '…', o.demo || watch ? 'demo' : '');
    const say = (t: string): void => { banner.textContent = t; banner.classList.add('on'); };

    // --- звук
    for (let i = 0; i < 4; i++) clock.at(start + i * beat, (t) => clock.click(t, i === 0));
    for (let b = 0; b < o.bars * 4; b++) clock.at(playT + b * beat, (t) => clock.click(t, b % 4 === 0));
    // у режимі перегляду (і за бажанням) патерн грає власний синтез на тому ж AudioContext — це дає точну синхронність курсора
    if (o.backing || watch) for (const n of notes) clock.at(n.time, (t) => clock.backing(n.lane, t, n.ghost ? 0.4 : n.level === 2 ? 1.2 : 1));
    clock.start();

    // --- вхід
    let level = 0;
    const sim = o.demo ? simulateDrummer(notes, tol) : [];
    let simI = 0;
    const lastT: Record<Lane, number> = { kick: -9, snare: -9, hat: -9 };
    const handle = (e: HitEvent): void => {
      if (!judging || paused) return;
      if (e.t < playT - 0.2) return; // до початку гри не оцінюємо
      if (e.t - lastT[e.lane] < 0.04 && e.t >= lastT[e.lane]) return; // подвійне спрацювання (мік + тап)
      lastT[e.lane] = e.t;
      judge.hit(e);
      level = Math.max(level, Math.min(1, e.level * 6 + 0.4));
    };
    const tap = (lane: Lane): void => {
      if (paused || ended) return;
      const t = ctx.currentTime;
      if (watch && !judging) startJudging(t); // тап у перегляді вмикає оцінювання
      handle({ t, lane, conf: 1, level: 0.5, db: [0, 0, 0], centroid: 0 });
      hw.flash(lane, LANE_COLOR[lane], t);
    };
    const onKey = (e: KeyboardEvent): void => {
      const lane = KEYS[e.code];
      if (!lane || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT')) return;
      tap(lane);
    };
    window.addEventListener('keydown', onKey);
    const onStageDown = (e: PointerEvent): void => { if (view === 'highway' && e.target === hw.el) tap(hw.laneAt(e.clientX)); };
    stage.addEventListener('pointerdown', onStageDown);

    function startJudging(t: number): void { judge.from = t + tol * 1.6; judging = true; }
    async function attachMic(): Promise<void> {
      if (mic || ended) return;
      micBtn.disabled = true;
      try {
        mic = await openMic(ctx);
      } catch (e) {
        const k = e instanceof MicError ? e.kind : 'other';
        say(`${MIC_MESSAGES[k].title} Грайте клавішами K S H або тапами по смугах.`);
        setBadge('Без мікрофона · K S H / тап', 'demo');
        micBtn.disabled = false;
        return;
      }
      if (ended) { mic.stop(); return; }
      if (!judging) startJudging(ctx.currentTime);
      micBtn.remove();
      setBadge('Мікрофон увімкнено');
      const n = store.noise();
      const det = new OnsetDetector({ sens: store.sensitivity(), noise: n && n.path === mic.path ? n.v : null });
      mic.onFrame = (f) => {
        if (paused) return;
        // «хвіст динаміка»: після власного звуку поріг вище
        det.boost = clock.ownNear(f.t - latency, 0, 0.08) ? 1.5 : 1;
        const e = det.push(f);
        if (!e) return;
        // ехо власного кліку/бекінгу: ~30 мс після очікуваного приходу звуку до мікрофона
        if (!o.headphones && clock.ownNear(e.t - latency, 0.005, 0.03)) return;
        handle({ ...e, t: e.t - latency });
      };
    }
    if (!o.demo && !watch) void attachMic();

    judge.onJudge = (j) => {
      const now = ctx.currentTime;
      const col = Highway.verdictColor(j.v);
      hw.flash(j.lane, j.v === 'WRONG' || j.v === 'MISS' ? '#ff3b3b' : LANE_COLOR[j.lane], now);
      const ms = `${sgn(j.dt * 1000)} мс`;
      hw.pop(j.lane, j.v === 'MISS' ? 'MISS' : j.v === 'WRONG' ? '✕' : sgn(j.dt * 1000), col, now);
      staff?.mark(j.t, j.lane, MARK[j.v], j.v === 'MISS', j.v === 'MISS' ? 'MISS' : j.v === 'WRONG' ? '✕' : sgn(j.dt * 1000));
      const vib = VIB[j.v];
      if (o.haptics && vib) { try { navigator.vibrate?.(vib); } catch { /* vibrate недоступний */ } }
      verdict.style.color = col;
      verdict.replaceChildren(VTEXT[j.v], j.v === 'MISS' ? '' : h('small', {}, `${LANE_LABEL[j.lane]} · ${ms}${j.low ? ' · низька впевненість' : ''}`));
      verdict.dataset.at = String(now);
    };
    judge.onMarker = (m) => {
      const now = ctx.currentTime;
      const col = m.kind === 'wrong' ? '#ff3b3b' : m.kind === 'low' ? '#fb923c' : '#a9b6d0';
      hw.flash(m.lane, col, now);
      hw.pop(m.lane, m.text, col, now);
      staff?.mark(m.t, m.lane, 'extra');
    };

    // --- пауза (ручна й автоматична у фоні); час нот привʼязаний до AudioContext, тож зсуву немає
    const overlay = h('div', { class: 'lg-overlay' }, h('h2', {}, 'Пауза'), h('p', { class: 'mut' }, 'Гру зупинено.'),
      h('button', { class: 'lg-btn primary', type: 'button', onclick: () => resume() }, 'Продовжити'));
    function pause(): void { if (paused || ended || ctx.state !== 'running') return; paused = true; void ctx.suspend(); pauseBtn.textContent = 'Далі'; stage.append(overlay); }
    function resume(): void { if (!paused) return; void ctx.resume().then(() => { paused = false; pauseBtn.textContent = 'Пауза'; overlay.remove(); }); }
    const onVis = (): void => { if (document.hidden) pause(); };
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
      if (watch) { finish(null); return; }
      judge.tick(Infinity);
      const summary = summarize(judge);
      const key = o.preset.id;
      const prev = store.best(key, o.diff);
      const newBest = !o.demo && summary.score > prev;
      if (newBest) {
        store.setBest(key, o.diff, summary.score);
        store.setBestMeta(key, o.diff, { acc: Math.round(summary.hitPct), grade: summary.grade, date: new Date().toISOString().slice(0, 10) });
      }
      finish({ summary, best: o.demo ? 0 : Math.max(prev, summary.score), newBest });
    };

    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const now = ctx.currentTime;
      if (!paused) {
        while (simI < sim.length && sim[simI].t <= now) handle(sim[simI++]);
        if (judging) judge.tick(now);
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
      const c = judge.counts;
      const judged = c.PERFECT + c.GOOD + c.EARLY + c.LATE + c.MISS + c.WRONG;
      acc.textContent = judged ? `${Math.round(((c.PERFECT + c.GOOD) / judged) * 100)} %` : '— %';
      combo.firstChild!.textContent = String(judge.combo);
      (combo.lastChild as HTMLElement).textContent = `КОМБО ×${judge.multiplier}`;
      const at = Number(verdict.dataset.at ?? -9);
      verdict.style.opacity = String(Math.max(0, 1 - (now - at) / 0.9));
      if (now < playT) count.textContent = String(Math.max(1, Math.min(4, Math.floor((now - start) / beat) + 1 || 1))); else count.textContent = '';
      if (view === 'highway') hw.draw(now, notes, playT); else staff?.update(now);
      if (watch ? now > endT + 0.3 : now > endT + tol * 1.6 + 0.4 && judge.done) end();
    };
    raf = requestAnimationFrame(frame);

    cleanup = (): void => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('keydown', onKey);
      stage.removeEventListener('pointerdown', onStageDown);
      staff?.destroy();
      clock.stop();
      mic?.stop();
      wake.release();
      void ctx.close();
    };
  })();

  void onError;
  return { stop, result };
}
