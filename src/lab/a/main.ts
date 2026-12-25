// Lab A «Тримай ритм»: екрани старту, калібрування, сесії та підсумку.
import './style.css';
import { openInput, errText, secureProblem, type Input } from './audio';
import { openCalibration } from './calibration';
import { Demo } from './demo';
import { Matcher, tendencyOf, type Summary } from './matcher';
import { Metronome, MODE_LABEL, type Mode } from './metronome';
import { addSession, clearSessions, loadCalib, loadSessions } from './storage';
import { createSessionView, histogram, colorFor } from './view';
import { initSync } from '../../sync';
import { onRemote } from '../../sync/signal';

const app = document.getElementById('app')!;
const S = { mode: 'quarter' as Mode, bpm: 90, tol: 45, bars: 16, ramp: false, speaker: false, sigma: 18, bias: 0 };
let teardown: (() => void) | null = null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (v: number | null, d = 0) => (v === null ? '—' : (v > 0 ? '+' : '') + v.toFixed(d));
const confirmErase = () => confirm('Стерти історію сесій? Її буде стерто на всіх пристроях, що синхронізуються з базою.');

function showStart(notice?: string): void {
  teardown?.(); teardown = null;
  const problem = secureProblem(), cal = loadCalib(), hist = loadSessions().reverse();
  app.innerHTML = `<main class="screen">
  <h1>Тримай ритм <small>Lab A · спектральний flux</small></h1>
  ${notice ? `<div class="note">${esc(notice)}</div>` : ''}
  ${problem ? `<div class="note err" role="alert">${esc(problem)}</div>` : ''}
  ${cal ? `<p class="mut">Калібрування: затримка ${cal.offsetMs.toFixed(0)} мс, чутливість ${cal.sensitivity}.</p>`
    : '<p class="mut warn">Калібрування не виконано — зсув 0 мс. Рекомендуємо пройти його.</p>'}
  <section class="card"><h2>Режим</h2>
    <div class="seg" role="radiogroup">${(Object.keys(MODE_LABEL) as Mode[]).map((m) => `<button class="btn ${S.mode === m ? 'sel' : ''}" role="radio" aria-checked="${S.mode === m}" data-mode="${m}">${MODE_LABEL[m]}</button>`).join('')}</div>
    <div class="row"><button class="btn sq" id="bm" aria-label="Повільніше">−</button>
      <input type="range" id="bpm" min="60" max="190" value="${S.bpm}" aria-label="BPM"><button class="btn sq" id="bp" aria-label="Швидше">+</button>
      <b class="bpmv" id="bpmv">${S.bpm}</b><span>BPM</span></div>
    <div class="grid2">
      <label>Допуск <select id="tol">${[20, 45, 70].map((v) => `<option ${v === S.tol ? 'selected' : ''}>${v}</option>`).join('')}</select> мс</label>
      <label>Тактів <select id="bars">${[8, 16, 32, 0].map((v) => `<option value="${v}" ${v === S.bars ? 'selected' : ''}>${v || '∞'}</option>`).join('')}</select></label></div>
    <label class="chk"><input type="checkbox" id="ramp" ${S.ramp ? 'checked' : ''}> Темп-рамп: +4 BPM після такту з точністю ≥ 90 %</label>
    <label class="chk"><input type="checkbox" id="spk" ${S.speaker ? 'checked' : ''}> Без навушників (клік тихіший, ігнор 30 мс після кліку)</label>
  </section>
  <div class="actions">
    <button class="btn primary" id="go" ${problem ? 'disabled' : ''}>Почати (мікрофон)</button>
    <button class="btn" id="demo">Демо</button>
    <button class="btn" id="cal" ${problem ? 'disabled' : ''}>Калібрування</button>
    <button class="btn" id="cald">Калібрування (демо)</button></div>
  <details class="card"><summary>Параметри демо-барабанщика</summary>
    <label class="row">Джитер σ <input type="range" id="sig" min="5" max="60" value="${S.sigma}"> <b id="sigv">${S.sigma}</b> мс</label>
    <label class="row">Зсув <input type="range" id="bias" min="-30" max="30" value="${S.bias}"> <b id="biasv">${S.bias}</b> мс</label></details>
  <section class="card"><h2>Історія <button class="btn small" id="clr">Стерти</button></h2>
    ${hist.length ? `<table><tr><th>Дата</th><th>Режим</th><th>BPM</th><th>Влуч.</th><th>Сер.</th><th>σ</th></tr>${hist.map((r) => `<tr><td>${new Date(r.date).toLocaleString('uk', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${esc(r.mode)}</td><td>${esc(r.bpm)}</td><td>${r.hitPct.toFixed(0)}%</td><td>${fmt(r.mean)}</td><td>${r.std === null ? '—' : r.std.toFixed(0)}</td></tr>`).join('')}</table>` : '<p class="mut">Порожньо. Зберігаються лише числа, ніколи аудіо.</p>'}</section>
  <p class="mut small">Звук аналізується лише в браузері: не записується, не зберігається, не надсилається.</p>
  </main>`;
  const $ = <T extends HTMLElement>(id: string) => app.querySelector('#' + id) as T;
  app.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.onclick = () => { S.mode = b.dataset.mode as Mode; showStart(notice); });
  const setBpm = (v: number) => { S.bpm = Math.max(60, Math.min(190, v)); $<HTMLInputElement>('bpm').value = String(S.bpm); $('bpmv').textContent = String(S.bpm); };
  $('bpm').oninput = (e) => setBpm(+(e.target as HTMLInputElement).value);
  $('bm').onclick = () => setBpm(S.bpm - 1); $('bp').onclick = () => setBpm(S.bpm + 1);
  $('tol').onchange = (e) => { S.tol = +(e.target as HTMLSelectElement).value; };
  $('bars').onchange = (e) => { S.bars = +(e.target as HTMLSelectElement).value; };
  $('ramp').onchange = (e) => { S.ramp = (e.target as HTMLInputElement).checked; };
  $('spk').onchange = (e) => { S.speaker = (e.target as HTMLInputElement).checked; };
  $('sig').oninput = (e) => { S.sigma = +(e.target as HTMLInputElement).value; $('sigv').textContent = String(S.sigma); };
  $('bias').oninput = (e) => { S.bias = +(e.target as HTMLInputElement).value; $('biasv').textContent = String(S.bias); };
  $('clr').onclick = () => { if (confirmErase()) { clearSessions(); showStart(notice); } };
  $('go').onclick = () => void startSession(false);
  $('demo').onclick = () => void startSession(true);
  $('cal').onclick = () => void openCalibration(app, { demo: false, onClose: showStart });
  $('cald').onclick = () => void openCalibration(app, { demo: true, onClose: showStart });
}

async function startSession(demo: boolean): Promise<void> {
  teardown?.();
  const cal = loadCalib();
  let input: Input;
  try { input = await openInput(demo); } catch (e) { showStart(errText(e)); return; }
  const ctx = input.ctx, offsetMs = cal?.offsetMs ?? 0;
  input.config({ sens: cal?.sensitivity ?? 50, floor: cal?.floor ?? 10, speaker: S.speaker, offsetMs });
  const matcher = new Matcher(S.tol, offsetMs / 1000, S.speaker);
  const metro = new Metronome(ctx, { bpm: S.bpm, mode: S.mode, maxBars: S.bars, speaker: S.speaker });
  const dr = demo ? new Demo(S.sigma, S.bias) : null;
  const view = createSessionView(app, { tol: S.tol, micOn: !demo, onStop: () => finish() });
  view.info(`${MODE_LABEL[S.mode]} · ${S.bpm} BPM${S.ramp ? ' · рамп' : ''}${S.speaker ? ' · динамік' : ''}${cal ? '' : ' · без калібрування'}`);
  let wake: WakeLockSentinel | null = null, done = false;
  navigator.wakeLock?.request('screen').then((w) => { wake = w; if (done) void w.release(); }).catch(() => {});

  metro.onClick = (t) => { matcher.addClick(t); input.click(t); };
  metro.onTarget = (t, bar) => { matcher.addTarget(t, bar); dr?.addTarget(t); };
  metro.onBeat = (t, beat, ci) => setTimeout(() => { if (!done) { view.beat(beat, ci); view.info(`${MODE_LABEL[S.mode]} · ${metro.bpm} BPM${ci ? ' · відлік' : ''}`); } }, Math.max(0, (t - ctx.currentTime) * 1000));
  const handle = (raw: number, strength: number) => {
    const e = matcher.onDetection(raw);
    if (!e) return;
    view.push(e); view.stats(matcher.rolling()); input.bump(strength);
  };
  input.onOnset = handle;
  input.onLevel = (l) => view.level(l);
  input.onEnded = () => finish('Мікрофон відключено — сесію зупинено.');

  const loop = window.setInterval(() => {
    const now = ctx.currentTime;
    if (dr) for (const t of dr.flush(now)) handle(t, 3);
    for (const acc of matcher.update(now)) if (S.ramp && acc >= 0.9) metro.setBpm(metro.bpm + 4);
    if (ctx.state === 'suspended') void ctx.resume();
    if (now > metro.endTime + 0.4) finish();
  }, 30);
  const onVis = () => { if (document.hidden) finish('Вкладка пішла у фон — сесію зупинено.'); };
  document.addEventListener('visibilitychange', onVis);

  function cleanup(): void {
    done = true; clearInterval(loop); metro.stop(); view.destroy();
    document.removeEventListener('visibilitychange', onVis);
    void (wake as WakeLockSentinel | null)?.release().catch(() => {});
  }
  function finish(notice?: string): void {
    if (done) return;
    const sum = matcher.finalize(ctx.currentTime);
    const range = metro.bpmMin === metro.bpmMax ? String(metro.bpmMin) : `${metro.bpmMin}–${metro.bpmMax}`;
    cleanup(); input.stop(); teardown = null;
    if (sum.expected > 0) addSession({ date: Date.now(), mode: MODE_LABEL[S.mode], bpm: range, hitPct: sum.hitPct, mean: sum.mean, std: sum.std });
    showSummary(sum, range, demo, notice);
  }
  teardown = () => { if (!done) { cleanup(); input.stop(); } };
  metro.start();
}

function showSummary(s: Summary, bpm: string, demo: boolean, notice?: string): void {
  app.innerHTML = `<main class="screen"><h1>Підсумок${demo ? ' <small>демо</small>' : ''}</h1>
  ${notice ? `<div class="note">${esc(notice)}</div>` : ''}
  ${s.expected === 0 ? '<p>Сесію зупинено до першого очікуваного удару — даних немає.</p>' : `
  <div class="stats">
    <div><b style="color:${s.hitPct >= 80 ? '#34d399' : s.hitPct >= 50 ? '#fbbf24' : '#f87171'}">${s.hitPct.toFixed(0)}%</b><span>влучань (${s.hits}/${s.expected})</span></div>
    <div><b style="color:${s.mean === null ? '' : colorFor(s.mean)}">${fmt(s.mean)} мс</b><span>середнє відхилення</span></div>
    <div><b style="color:${s.std === null ? '' : colorFor(s.std)}">${s.std === null ? '—' : s.std.toFixed(0) + ' мс'}</b><span>стабільність (σ)</span></div>
    <div><b>${esc(s.tendency)}</b><span>тенденція</span></div>
    <div><b>${s.mistimed}</b><span>не в такт</span></div>
    <div><b>${s.missed}</b><span>пропущено</span></div>
    <div><b>${s.extra}</b><span>зайвих</span></div>
    <div><b>${esc(bpm)}</b><span>BPM · ${esc(MODE_LABEL[S.mode])}</span></div></div>
  ${histogram(s.devs)}<p class="mut small">Розподіл відхилень, мс (ліворуч — рано, праворуч — пізно). Допуск ±${S.tol} мс.</p>
  ${s.devs.length < 8 ? `<p class="mut">Замало ударів для надійної тенденції (${tendencyOf(null)}).</p>` : ''}`}
  <div class="actions"><button class="btn primary" id="again">Ще раз</button><button class="btn" id="home">На початок</button><button class="btn" id="clr">Стерти історію</button></div></main>`;
  (app.querySelector('#again') as HTMLElement).onclick = () => void startSession(demo);
  (app.querySelector('#home') as HTMLElement).onclick = () => showStart();
  (app.querySelector('#clr') as HTMLElement).onclick = () => { if (confirmErase()) { clearSessions(); showStart('Історію стерто.'); } };
}

initSync();
onRemote(() => { if (app.querySelector('#go')) showStart(); }); // лише стартовий екран
if (new URLSearchParams(location.search).get('demo') === '1') void startSession(true); else showStart();
