import './style.css';
import { analyze, coach, latencyOffset, nearestSlot, toSession, COUNT_IN_BEATS, type Analysis, type Target } from './analysis';
import { barsSvg, gaugeSvg, histSvg, lineSvg, sparkSvg } from './charts';
import { Clock } from './clock';
import { MIC_ERRORS, MicError, openMic } from './mic';
import { loadMeyda, Onset } from './onset';
import { SimDrummer } from './sim';
import { addSession, clearSessions, defaultCalib, loadCalib, loadSessions, resetCalib, saveCalib, storageOk } from './store';
import { initSync } from '../../sync';
import { onRemote } from '../../sync/signal';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const DEMO_BARS = 10;

let calib = loadCalib();
let bpm = 90;
let ctx: AudioContext | null = null;
let clock: Clock | null = null;
let onset: Onset | null = null;
let sim: SimDrummer | null = null;
let micOn = false;
let running = false;
let mode: 'real' | 'demo' = 'real';
let hits: number[] = [];
let devs: number[] = [];
let sessT0 = 0;
let level = 0;
let last: { a: Analysis; saved: boolean; mode: 'real' | 'demo'; bpm: number; target: Target } | null = null;
let progFilter: 'real' | 'demo' = 'real';
let calHits: number[] = [];
let calTaps = false;

// ---------- загальне ----------
function showErr(msg: string, demoBtn = true): void {
  const e = $('err'); e.textContent = msg; e.hidden = false;
  if (demoBtn) {
    const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Demo-режим';
    b.onclick = () => { e.hidden = true; tab('live'); void startSession('demo'); };
    e.append(document.createElement('br'), b);
  }
}
const clearErr = () => { $('err').hidden = true; };
function tab(name: string): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs button')) b.classList.toggle('on', b.dataset.tab === name);
  for (const s of document.querySelectorAll<HTMLElement>('.panel')) s.hidden = s.id !== name;
  if (name === 'prog') renderProgress();
}
function setMic(on: boolean, label?: string): void {
  micOn = on;
  $('mic').classList.toggle('on', on);
  $('micTxt').textContent = label ?? (on ? '🎙 Мікрофон увімкнено' : 'Мікрофон вимкнено');
  $('stopMic').hidden = !on;
}
function getCtx(): AudioContext {
  if (!ctx) { ctx = new AudioContext({ latencyHint: 'interactive' }); clock = new Clock(ctx); }
  if (ctx.state !== 'running') void ctx.resume();
  return ctx;
}
function applyOpts(): void {
  if (!onset) return;
  onset.opts = { sens: calib.sens, noiseFlux: calib.noiseFlux, noRms: calib.noiseDb === null ? 0.003 : 10 ** (calib.noiseDb / 20), speaker: ($('speaker') as HTMLInputElement).checked };
}

async function ensureMic(): Promise<boolean> {
  if (micOn && onset) return true;
  clearErr();
  try {
    const c = getCtx();
    if (!c.audioWorklet) throw new MicError('unsupported');
    const stream = await openMic();
    let meyda;
    try { meyda = await loadMeyda(); } catch { stream.getTracks().forEach((t) => t.stop()); showErr('Не вдалося завантажити бібліотеку аналізу (Meyda). Demo-режим працює без неї.'); return false; }
    const an = c.createAnalyser(); an.fftSize = 1024;
    onset = new Onset(c, meyda, stream, an);
    await onset.start();
    onset.clickTimes = () => clock?.clicks ?? [];
    onset.onHit = onRealHit;
    onset.onFrame = (f) => { level = Math.max(level * 0.8, Math.min(1, f.rms * 6)); };
    applyOpts();
    setMic(true);
    return true;
  } catch (e) {
    onset?.stop(); onset = null; setMic(false);
    showErr(MIC_ERRORS[e instanceof MicError ? e.kind : 'other']);
    return false;
  }
}
function releaseMic(): void { onset?.stop(); onset = null; setMic(false); }

// ---------- осцилограма / метр ----------
function drawWave(cv: HTMLCanvasElement): void {
  const g = cv.getContext('2d'); if (!g) return;
  g.clearRect(0, 0, cv.width, cv.height);
  g.strokeStyle = '#5aa9ff'; g.lineWidth = 2; g.beginPath();
  if (onset) {
    const buf = new Float32Array(onset.analyser.fftSize); onset.analyser.getFloatTimeDomainData(buf);
    for (let i = 0; i < buf.length; i += 4) { const x = (i / buf.length) * cv.width, y = cv.height / 2 - buf[i] * cv.height * 0.45; i ? g.lineTo(x, y) : g.moveTo(x, y); }
  } else { g.moveTo(0, cv.height / 2); g.lineTo(cv.width, cv.height / 2); }
  g.stroke();
  g.fillStyle = '#4cc38a'; g.fillRect(0, cv.height - 6, cv.width * level, 6);
}
function loop(): void {
  if (!$('live').hidden) drawWave($('wave') as HTMLCanvasElement);
  if (!$('cal').hidden) drawWave($('calWave') as HTMLCanvasElement);
  level *= 0.95;
  requestAnimationFrame(loop);
}

// ---------- сесія ----------
function onRealHit(tRaw: number): void {
  const t = tRaw - calib.offsetMs / 1000;
  if (calTaps) calHits.push(tRaw);
  $('calHits').textContent = String(Number($('calHits').textContent) + 1);
  if (running) addHit(t);
}
function addHit(t: number): void {
  if (!clock) return;
  hits.push(t); level = 1;
  const { slot, dev } = nearestSlot(t, sessT0, bpm);
  if (slot >= COUNT_IN_BEATS * 2 && Math.abs(dev) < 150) {
    devs.push(dev);
    $('lastDev').textContent = (dev > 0 ? '+' : '') + Math.round(dev);
    $('spark').innerHTML = sparkSvg(devs, calib.tolMs);
  }
  $('hitN').textContent = String(hits.length);
}
function setBpm(v: number): void { bpm = Math.min(190, Math.max(60, v)); $('bpm').textContent = String(bpm); }

async function startSession(m: 'real' | 'demo'): Promise<void> {
  if (running) return;
  mode = m; clearErr();
  if (m === 'real' && !(await ensureMic())) return;
  const c = getCtx(); if (!clock) return;
  hits = []; devs = []; $('hitN').textContent = '0'; $('lastDev').textContent = '—'; $('barN').textContent = 'відлік';
  $('spark').innerHTML = sparkSvg([], calib.tolMs); $('liveMsg').textContent = '';
  sim?.stop(); sim = m === 'demo' ? new SimDrummer(c, addHit) : null;
  if (m === 'demo') setMic(true, 'Demo: симульований барабанщик (мікрофон не використовується)');
  applyOpts();
  clock.onBeat = (beat, time) => {
    sim?.onBeat(beat, time, clock!.spb);
    const bar = Math.floor(beat / 4);
    setTimeout(() => { if (running) $('barN').textContent = bar === 0 ? 'відлік' : String(bar); }, Math.max(0, (time - c.currentTime) * 1000));
    if (m === 'demo' && bar > DEMO_BARS && beat % 4 === 0) setTimeout(() => void stopSession(), 400);
  };
  clock.start(bpm); sessT0 = clock.t0; running = true;
  setLiveButtons();
}
function setLiveButtons(): void {
  $('start').hidden = running; $('demo').hidden = running; $('stop').hidden = !running;
  for (const b of document.querySelectorAll<HTMLButtonElement>('.bpm .btn')) b.disabled = running;
  ($('target') as HTMLSelectElement).disabled = running;
}
async function stopSession(): Promise<void> {
  if (!running || !ctx || !clock) return;
  running = false;
  const endT = ctx.currentTime;
  clock.stop(); sim?.stop(); sim = null;
  if (mode === 'demo') setMic(false); else releaseMic();
  setLiveButtons();
  const target = ($('target') as HTMLSelectElement).value as Target;
  const a = analyze(hits, sessT0, endT, bpm, target, calib.tolMs);
  last = { a, saved: false, mode, bpm, target };
  renderSummary(); tab('sum');
}

// ---------- підсумок ----------
const fm = (x: number | null, d = 0) => (x === null ? '—' : (x > 0 ? '+' : '') + x.toFixed(d));
function renderSummary(): void {
  const s = $('sum');
  if (!last) { s.innerHTML = '<h2>Підсумок</h2><p class="out">Ще немає сесії.</p>'; return; }
  const { a } = last, enough = a.bars >= 4;
  const rd = a.mean === null ? '—' : Math.abs(a.mean) <= 10 ? 'рівно' : a.mean < 0 ? 'поспішаєш' : 'гальмуєш';
  const bi = a.barAcc.length ? a.barAcc.indexOf(Math.max(...a.barAcc)) + 1 : 0, wi = a.barAcc.length ? a.barAcc.indexOf(Math.min(...a.barAcc)) + 1 : 0;
  s.innerHTML = `<h2>Підсумок ${last.mode === 'demo' ? '<span class="tag">demo</span>' : ''}</h2>
  ${enough ? '' : '<div class="err">Замало даних: потрібно щонайменше 4 такти — сесію не буде збережено.</div>'}
  <div class="grid">
   <div class="stat"><b>${a.hitPct === null ? '—' : Math.round(a.hitPct) + '%'}</b><small>влучань (±${calib.tolMs} мс)</small></div>
   <div class="stat"><b>${fm(a.mean)} мс</b><small>середнє відхилення</small></div>
   <div class="stat"><b>${a.std === null ? '—' : '±' + a.std.toFixed(0) + ' мс'}</b><small>стабільність (σ)</small></div>
   <div class="stat"><b>${a.missed} / ${a.extra}</b><small>пропущені / зайві</small></div></div>
  <div class="card"><h3>Тренер</h3>${coach(a).map((t) => `<div class="tip">${t}</div>`).join('')}</div>
  <div class="card"><h3>Поспішаєш ↔ гальмуєш: ${rd}</h3>${gaugeSvg(a.mean)}</div>
  <div class="card"><h3>Гістограма відхилень (мс)</h3>${histSvg(a.devs, calib.tolMs)}</div>
  <div class="card"><h3>Точність по тактах (%)</h3>${barsSvg(a.barAcc)}
   ${a.barAcc.length ? `<p>Найкращий такт: <b>${bi}</b> (${Math.round(a.barAcc[bi - 1])}%) · найгірший: <b>${wi}</b> (${Math.round(a.barAcc[wi - 1])}%)</p>` : ''}</div>
  <div class="row"><button class="btn pri" id="again">Ще раз</button><button class="btn" id="save" ${enough && !last.saved ? '' : 'disabled'}>${last.saved ? 'Збережено' : 'Зберегти'}</button></div>
  <p id="saveMsg" class="out"></p>`;
  $('again').onclick = () => tab('live');
  $('save').onclick = () => {
    if (!last || last.saved) return;
    const ok = addSession(toSession(last.a, last.bpm, last.mode, last.target, Date.now()));
    last.saved = ok; $('save').textContent = ok ? 'Збережено' : 'Зберегти';
    ($('save') as HTMLButtonElement).disabled = ok;
    $('saveMsg').textContent = ok ? '' : 'Не вдалося зберегти (сховище недоступне) — працюю без історії.';
  };
}

// ---------- прогрес ----------
function renderProgress(): void {
  const all = loadSessions(), list = all.filter((x) => x.mode === progFilter);
  const d = (t: number) => new Date(t).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' });
  $('prog').innerHTML = `<h2>Прогрес</h2>
  ${storageOk ? '' : '<div class="err">Локальне сховище недоступне — історії не буде.</div>'}
  <div class="seg"><button class="btn ${progFilter === 'real' ? 'on' : ''}" data-f="real">Реальні</button><button class="btn ${progFilter === 'demo' ? 'on' : ''}" data-f="demo">Demo</button></div>
  ${list.length ? `<div class="card"><h3>Середнє відхилення (мс)</h3>${lineSvg(list.map((x) => x.mean), 'Середнє відхилення', true)}</div>
  <div class="card"><h3>Стабільність σ (мс, менше — краще)</h3>${lineSvg(list.map((x) => x.std), 'Стабільність', false)}</div>
  <div class="card"><h3>Сесії</h3><ul class="sess">${[...list].reverse().map((x) => `<li><span>${d(x.ts)} · ${x.bpm} BPM · ${x.bars} т.</span><span>${x.hitPct === null ? '—' : Math.round(x.hitPct) + '%'} · ${fm(x.mean)} мс · σ ${x.std === null ? '—' : x.std.toFixed(0)}</span></li>`).join('')}</ul></div>`
    : '<p class="out">Ще немає збережених сесій цього типу.</p>'}
  <div class="row"><button class="btn" id="wipe">Стерти історію</button></div>`;
  for (const b of $('prog').querySelectorAll<HTMLButtonElement>('[data-f]')) b.onclick = () => { progFilter = b.dataset.f as 'real' | 'demo'; renderProgress(); };
  $('wipe').onclick = () => { if (confirm('Стерти всю історію сесій? Її буде стерто на всіх пристроях, що синхронізуються з базою.')) { clearSessions(); renderProgress(); } };
}

// ---------- калібрування ----------
function syncCalUi(): void {
  ($('sens') as HTMLInputElement).value = String(calib.sens); $('sensV').textContent = calib.sens + '%';
  ($('tol') as HTMLInputElement).value = String(calib.tolMs); $('tolV').textContent = String(calib.tolMs);
  if (calib.calibrated) {
    $('calLatOut').textContent = `Офсет: ${calib.offsetMs.toFixed(0)} мс`;
    $('calNoiseOut').textContent = calib.noiseDb === null ? '—' : `Шум: ${calib.noiseDb.toFixed(0)} дБ`;
  } else { $('calLatOut').textContent = '—'; $('calNoiseOut').textContent = '—'; }
}
async function calLatency(): Promise<void> {
  if (running) return;
  if (!(await ensureMic())) return;
  const c = getCtx(); if (!clock) return;
  calHits = []; calTaps = true; $('calLatOut').textContent = 'Слухай клік і грай разом з ним…';
  const n = 8, bpmC = 80;
  clock.onBeat = null; clock.start(bpmC, true);
  const t0 = clock.t0;
  await new Promise((r) => setTimeout(r, ((t0 - c.currentTime) + (n + 1) * (60 / bpmC) + 0.6) * 1000));
  clock.stop(); calTaps = false;
  const clicks = clock.clicks.slice(1, n + 1); // перший клік — підготовчий
  const off = latencyOffset(clicks, calHits);
  if (off === null) { $('calLatOut').textContent = 'Замало ударів (потрібно ≥4 з 8). Збільш чутливість або грай гучніше.'; return; }
  calib.offsetMs = off; calib.calibrated = true; saveCalib(calib);
  $('calLatOut').textContent = `Офсет: ${off.toFixed(0)} мс (збережено)`;
}
async function calNoise(): Promise<void> {
  if (running || !(await ensureMic()) || !onset) return;
  $('calNoiseOut').textContent = 'Тиша… 3 с';
  onset.collect = { flux: [], rms: [] };
  await new Promise((r) => setTimeout(r, 3000));
  const col = onset.collect; onset.collect = null;
  if (!col.rms.length) { $('calNoiseOut').textContent = 'Немає даних.'; return; }
  const m = col.rms.reduce((s, x) => s + x, 0) / col.rms.length;
  const fm_ = col.flux.reduce((s, x) => s + x, 0) / col.flux.length;
  const fs = Math.sqrt(col.flux.reduce((s, x) => s + (x - fm_) ** 2, 0) / col.flux.length);
  calib.noiseDb = 20 * Math.log10(Math.max(m, 1e-6)); calib.noiseFlux = Math.max(0.05, fm_ + 3 * fs); calib.calibrated = true;
  saveCalib(calib); applyOpts();
  $('calNoiseOut').textContent = `Шум: ${calib.noiseDb.toFixed(0)} дБ (збережено)`;
}

// ---------- ініціалізація ----------
function init(): void {
  if (!window.isSecureContext) showErr('Сторінка відкрита не по HTTPS/localhost, тому браузер не дасть доступ до мікрофона. ' + MIC_ERRORS.insecure);
  $('bpm').textContent = String(bpm);
  syncCalUi(); $('spark').innerHTML = sparkSvg([], calib.tolMs);
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs button')) b.onclick = () => tab(b.dataset.tab!);
  for (const b of document.querySelectorAll<HTMLButtonElement>('.bpm [data-d]')) b.onclick = () => setBpm(bpm + Number(b.dataset.d));
  $('sens').oninput = () => { calib.sens = Number(($('sens') as HTMLInputElement).value); $('sensV').textContent = calib.sens + '%'; saveCalib(calib); applyOpts(); };
  $('tol').oninput = () => { calib.tolMs = Number(($('tol') as HTMLInputElement).value); $('tolV').textContent = String(calib.tolMs); saveCalib(calib); };
  $('speaker').onchange = applyOpts;
  $('calLat').onclick = () => void calLatency();
  $('calTap').onclick = () => { if (calTaps && ctx) calHits.push(ctx.currentTime - 0.0); };
  $('calNoise').onclick = () => void calNoise();
  $('calSkip').onclick = () => { calib = { ...defaultCalib(), calibrated: true }; saveCalib(calib); syncCalUi(); tab('live'); };
  $('calReset').onclick = () => { resetCalib(); calib = defaultCalib(); syncCalUi(); applyOpts(); };
  $('calDone').onclick = () => tab('live');
  $('start').onclick = () => void startSession('real');
  $('demo').onclick = () => void startSession('demo');
  $('stop').onclick = () => void stopSession();
  $('stopMic').onclick = () => { if (running) void stopSession(); else releaseMic(); };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && running) { void stopSession(); $('liveMsg').textContent = 'Вкладку згорнуто — сесію зупинено.'; }
  });
  if (calib.calibrated) tab('live');
  renderSummary();
  requestAnimationFrame(loop);
}
initSync();
onRemote(() => {
  if (running || calTaps) return;
  calib = loadCalib(); syncCalUi(); applyOpts();
  if (!$('prog').hidden) renderProgress();
});
init();
