import './import.css';
import { announce, h } from '../../dom';
import { confirmDialog } from '../dialogs';
import { audioSupported, StudioEngine } from '../engine';
import { TRACKS, TRACK_LABEL, clampBpm, type ImportMeta, type Preset, type Tracks } from '../presets';
import { decodeFile, drawWave, ImportError, MAX_SEGMENT_SEC, type Decoded } from './decode';
import { buildBarsStat, dedupeConsecutive, hits, representative } from './pattern';
import { makePreset, nextImportName, roomLeft, savePresets } from './save';
import type { AnalysisResult, AnalyzeRequest, WorkerOut } from './types';

export interface ImportDeps {
  /** Зупиняє основний транспорт Studio. */
  stopMain: () => void;
  /** Пресет(и) збережено: відкрити перший у Studio; swing — якщо користувач обрав застосувати. */
  onSaved: (presets: Preset[], swing: number | null) => void;
  opener?: HTMLElement | null;
}

type Step = 'file' | 'segment' | 'analyze' | 'result';
const STEPS: [Step, string][] = [['file', 'Файл'], ['segment', 'Фрагмент'], ['analyze', 'Аналіз'], ['result', 'Результат']];
const MIN_SEG = 4;
const MAX_SET = 8;
const MAX_ALL = 32;
const fmtT = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const confLabel = (c: number): string => (c < 0.35 ? 'низька' : c < 0.65 ? 'середня' : 'висока');

export function openImportSheet(deps: ImportDeps): void {
  const appRoot = document.getElementById('app');
  const prevFocus = deps.opener ?? (document.activeElement as HTMLElement | null);
  let step: Step = 'file';
  let url = '';
  let dec: Decoded | null = null;
  let segA = 0, segB = 0;
  let worker: Worker | null = null;
  let gen = 0;
  let busy = false;
  let res: AnalysisResult | null = null;
  let bars: Tracks[] = [];
  let bar = 0, rep = 0;
  let useSwing = false;
  let skipped = 0;
  let loop = false;
  let bpm = 120;
  let name = '';
  let error = '';
  let progress = 0, stage = '';
  const set = new Set<number>();
  let engine: StudioEngine | null = null;
  let playBtn: HTMLButtonElement | null = null;
  let audioEl: HTMLAudioElement | null = null;

  const title = h('h2', {}, 'Імпорт з треку');
  const steps = h('div', { class: 'im-steps', 'aria-label': 'Кроки' });
  const body = h('div', { class: 'im-body' });
  const closeBtn = h('button', { type: 'button', class: 'st-btn icon', 'aria-label': 'Закрити імпорт', onclick: () => void close() }, '×');
  const sheet = h('div', { class: 'im-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Імпорт барабанів з треку' },
    h('header', { class: 'im-head' }, title, closeBtn), steps, body);
  document.body.append(sheet);
  appRoot?.setAttribute('inert', '');

  const keydown = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); void close(); } };
  document.addEventListener('keydown', keydown);

  function stopPlayback(): void { engine?.stop(); audioEl?.pause(); if (playBtn) playBtn.textContent = '▶ Грати патерн'; }

  async function close(): Promise<void> {
    if (busy && !(await confirmDialog('Аналіз ще триває. Перервати й закрити?', 'Закрити', true))) return;
    gen++;
    worker?.terminate(); worker = null;
    stopPlayback();
    engine = null;
    if (url) URL.revokeObjectURL(url);
    url = ''; dec = null; res = null; // файл і PCM не зберігаються після закриття
    document.removeEventListener('keydown', keydown);
    appRoot?.removeAttribute('inert');
    sheet.remove();
    prevFocus?.focus?.();
  }

  const go = (s: Step): void => { step = s; error = ''; render(); };

  // ---------- Крок 1: файл ----------
  async function pick(f: File | undefined): Promise<void> {
    if (!f || busy) return;
    busy = true; error = ''; progress = 0; stage = 'Декодування…';
    const my = ++gen;
    render();
    try {
      const d = await decodeFile(f);
      if (my !== gen) return;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(f); dec = d;
      segA = 0; segB = Math.min(d.duration, MAX_SEGMENT_SEC);
      busy = false;
      go('segment');
      if (d.duration > MAX_SEGMENT_SEC) error = `Файл задовгий (макс. ${MAX_SEGMENT_SEC / 60} хв) — оберіть фрагмент.`;
      render();
    } catch (e) {
      if (my !== gen) return;
      busy = false;
      error = e instanceof ImportError ? e.message : 'Не вдалося обробити файл.';
      render();
    }
  }

  function viewFile(): HTMLElement {
    const input = h('input', { type: 'file', accept: 'audio/*,.mp3,.wav,.m4a,.ogg', hidden: true, 'aria-label': 'Аудіофайл', onchange: () => { const f = input.files?.[0]; input.value = ''; void pick(f); } });
    const drop = h('div', { class: 'im-drop' },
      h('div', {}, busy ? stage : 'Перетягніть сюди аудіофайл (mp3, wav, m4a, ogg)'),
      h('button', { type: 'button', class: 'st-btn primary', disabled: busy, onclick: () => input.click() }, 'Обрати файл'), input);
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); void pick(e.dataTransfer?.files?.[0]); });
    return h('div', { class: 'im-col' }, drop, h('p', { class: 'im-err', role: 'alert' }, error),
      h('p', { class: 'im-note' }, 'Лише для особистого навчання; файл не залишає пристрій. Розпізнавання відбувається локально, у браузері; зберігається лише отриманий патерн.'),
      h('p', { class: 'im-note' }, 'Точність наближена: на щільних міксах із вокалом і басом результат буде «схожим», а не нотно-точним — його можна відредагувати в сітці.'));
  }

  // ---------- Крок 2: фрагмент ----------
  function viewSegment(): HTMLElement {
    const d = dec!;
    const cv = h('canvas', { class: 'im-wave', width: 600, height: 96, role: 'img', 'aria-label': 'Хвиля треку з виділеним фрагментом' });
    const paint = () => drawWave(cv, d.peaks, segA / d.duration, segB / d.duration);
    const outA = h('output', {}, fmtT(segA)), outB = h('output', {}, fmtT(segB));
    const len = h('p', { class: 'im-note' });
    const upd = () => { outA.textContent = fmtT(segA); outB.textContent = fmtT(segB); len.textContent = `Тривалість фрагмента: ${fmtT(segB - segA)}`; paint(); };
    const mk = (min = '0') => h('input', { type: 'range', class: 'st-range', min, max: String(Math.floor(d.duration)), step: '1' });
    const ra = mk(), rb = mk();
    ra.value = String(Math.floor(segA)); rb.value = String(Math.floor(segB));
    ra.addEventListener('input', () => {
      segA = Math.min(Number(ra.value), d.duration - MIN_SEG);
      if (segB - segA < MIN_SEG) segB = Math.min(d.duration, segA + MIN_SEG);
      if (segB - segA > MAX_SEGMENT_SEC) segB = segA + MAX_SEGMENT_SEC;
      rb.value = String(Math.floor(segB)); upd();
    });
    rb.addEventListener('input', () => {
      segB = Math.max(Number(rb.value), MIN_SEG);
      if (segB - segA < MIN_SEG) segA = Math.max(0, segB - MIN_SEG);
      if (segB - segA > MAX_SEGMENT_SEC) segA = segB - MAX_SEGMENT_SEC;
      ra.value = String(Math.floor(segA)); upd();
    });
    queueMicrotask(upd);
    const pre = h('audio', { controls: true, preload: 'none', src: url, 'aria-label': 'Оригінал' });
    return h('div', { class: 'im-col' }, h('p', { class: 'im-note' }, `Довжина треку: ${fmtT(d.duration)}. Для швидкості достатньо 20–60 с із чітким ритмом; максимум ${MAX_SEGMENT_SEC / 60} хв.`),
      cv,
      h('label', { class: 'im-field' }, 'Початок', ra, outA), h('label', { class: 'im-field' }, 'Кінець', rb, outB), len,
      h('p', { class: 'im-err', role: 'alert' }, error),
      h('p', { class: 'im-h' }, 'Прослухати оригінал (лише за натисканням)'), pre,
      h('div', { class: 'im-actions' },
        h('button', { type: 'button', class: 'st-btn', onclick: () => { audioEl?.pause(); pre.pause(); go('file'); } }, 'Назад'),
        h('button', { type: 'button', class: 'st-btn primary', onclick: () => { pre.pause(); analyze(); } }, 'Аналізувати')));
  }

  // ---------- Крок 3: аналіз ----------
  function analyze(): void {
    const d = dec!;
    const my = ++gen;
    busy = true; progress = 0; stage = 'Пошук ударів…';
    const a = Math.floor(segA * d.sampleRate), b = Math.min(d.mono.length, Math.floor(segB * d.sampleRate));
    const samples = d.mono.slice(a, b); // копія сегмента (≤10 хв ≈ 53 МБ) → передається воркеру
    go('analyze');
    worker = new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<WorkerOut>) => {
      if (my !== gen) return;
      const m = ev.data;
      if (m.type === 'progress') {
        const [lo, hi, txt] = m.stage === 'onsets' ? [0, 0.7, 'Пошук ударів…'] : m.stage === 'tempo' ? [0.7, 0.9, 'Темп і сітка…'] : [0.9, 1, 'Квантування…'];
        progress = lo + (hi - lo) * m.value; stage = txt; paintProgress();
      } else if (m.type === 'done') {
        worker?.terminate(); worker = null; busy = false;
        finish(m.result);
      } else {
        worker?.terminate(); worker = null; busy = false;
        error = m.message; go('segment'); error = m.message; render();
      }
    };
    worker.onerror = () => { if (my !== gen) return; worker?.terminate(); worker = null; busy = false; go('segment'); error = 'Помилка аналізу в браузері.'; render(); };
    const req: AnalyzeRequest = { samples, sampleRate: d.sampleRate };
    worker.postMessage(req, [samples.buffer]);
  }
  const barEl = h('div', { class: 'im-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', {}));
  const stageEl = h('p', { class: 'im-note', role: 'status' });
  function paintProgress(): void {
    const pct = Math.round(progress * 100);
    (barEl.firstElementChild as HTMLElement).style.width = `${pct}%`;
    barEl.setAttribute('aria-valuenow', String(pct));
    stageEl.textContent = `${stage} ${pct}%`;
  }
  function viewAnalyze(): HTMLElement {
    queueMicrotask(paintProgress);
    return h('div', { class: 'im-col' }, h('p', {}, 'Аналіз фрагмента…'), barEl, stageEl,
      h('div', { class: 'im-actions' }, h('button', { type: 'button', class: 'st-btn', onclick: cancel }, 'Скасувати')));
  }
  function cancel(): void { gen++; worker?.terminate(); worker = null; busy = false; go('segment'); }

  function finish(r: AnalysisResult): void {
    res = r;
    useSwing = false;
    rebuild();
    if (!bars.length) { error = 'У фрагменті немає жодного повного такту. Розширте фрагмент.'; go('segment'); error = 'У фрагменті немає жодного повного такту (потрібно хоча б 16 кроків). Розширте фрагмент.'; render(); return; }
    if (!bars.some((t) => hits(t) > 0)) { go('segment'); error = 'Ударів не знайдено — нічого зберігати.'; render(); return; }
    bpm = clampBpm(r.bpm);
    name = nextImportName();
    set.clear();
    go('result');
    announce(`Аналіз завершено: ${Math.round(r.bpm)} BPM`);
  }
  function rebuild(): void {
    if (!res) return;
    const st = buildBarsStat(res.onsets, res.grid, res.duration, useSwing ? res.swing : 0);
    bars = st.bars; skipped = st.skipped;
    rep = bars.length ? representative(bars) : 0;
    bar = rep;
  }

  // ---------- Крок 4: результат ----------
  const mix = () => ({
    ghostOn: true, mute: { ride: false, hat: false, snare: false, ghost: false, kick: false }, solo: { ride: false, hat: false, snare: false, ghost: false, kick: false },
    swing: useSwing && res ? res.swing : 0, customMute: {}, customSolo: {},
  });
  function viewResult(): HTMLElement {
    const r = res!;
    const preview = h('div', { class: 'im-grid', role: 'img', 'aria-label': 'Патерн вибраного такту' });
    const paintGrid = () => {
      preview.replaceChildren(...TRACKS.map((t) => h('div', { class: 'im-gr' }, h('span', {}, TRACK_LABEL[t]),
        ...bars[bar][t].map((v, i) => h('i', { class: `im-c${v ? ' on' : ''}${i && i % 4 === 0 ? ' q4' : ''}` })))));
    };
    paintGrid();
    const sel = h('select', { class: 'im-sel', 'aria-label': 'Такт' },
      ...bars.map((t, i) => h('option', { value: String(i) }, `Такт ${i + 1}${i === rep ? ' ★' : ''} · ударів: ${hits(t)}`)));
    sel.value = String(bar);
    const setInfo = h('span', { class: 'im-note' });
    const paintSet = () => { setInfo.textContent = set.size ? `У наборі: ${set.size}` : ''; saveSet.hidden = !set.size; saveSet.textContent = `Зберегти набір (${set.size})`; };
    sel.addEventListener('change', () => { bar = Number(sel.value); paintGrid(); });
    playBtn = h('button', { type: 'button', class: 'st-btn', onclick: () => void togglePlay() }, engine?.playing ? '■ Стоп' : '▶ Грати патерн');
    const audio = h('audio', { controls: true, preload: 'none', src: url, 'aria-label': 'Оригінал' });
    audioEl = audio;
    audio.addEventListener('play', () => {
      engine?.stop(); if (playBtn) playBtn.textContent = '▶ Грати патерн';
      if (audio.currentTime < segA || audio.currentTime >= segB) audio.currentTime = segA;
    });
    audio.addEventListener('timeupdate', () => {
      if (audio.currentTime < segB) return;
      if (loop) audio.currentTime = segA; else { audio.pause(); audio.currentTime = segA; }
    });
    const loopBox = h('input', { type: 'checkbox', checked: loop });
    loopBox.addEventListener('change', () => { loop = loopBox.checked; });
    const bpmIn = h('input', { type: 'number', min: '60', max: '190', value: bpm, inputmode: 'numeric', 'aria-label': 'BPM' });
    bpmIn.addEventListener('change', () => { bpm = clampBpm(Number(bpmIn.value) || bpm); bpmIn.value = String(bpm); engine?.setBpm(bpm); });
    const nameIn = h('input', { type: 'text', maxlength: '60', class: 'st-input', value: name, 'aria-label': 'Назва пресета' });
    nameIn.addEventListener('input', () => { name = nameIn.value; });
    const msg = h('p', { class: 'im-err', role: 'alert' });
    const saveAll = h('button', { type: 'button', class: 'st-btn', onclick: () => save('all', msg) }, 'Усі такти');
    const saveSet = h('button', { type: 'button', class: 'st-btn', hidden: true, onclick: () => save('set', msg) }, '');
    paintSet();
    const swingBox = h('input', { type: 'checkbox', checked: useSwing });
    swingBox.addEventListener('change', () => { useSwing = swingBox.checked; const keep = bar; rebuild(); bar = Math.min(keep, bars.length - 1); set.clear(); render(); });
    return h('div', { class: 'im-col' },
      h('div', { class: 'im-stats' },
        h('label', { class: 'im-stat' }, bpmIn, h('span', {}, 'BPM (можна виправити)')),
        h('div', { class: 'im-stat' }, h('b', {}, confLabel(r.confidence)), h('span', {}, `впевненість ${Math.round(r.confidence * 100)}%`)),
        h('div', { class: 'im-stat' }, h('b', {}, `${r.swing}%`), h('span', {}, 'swing (порада)'))),
      r.warnings.drift || r.warnings.meter ? h('p', { class: 'im-warn', role: 'status' }, 'Темп/розмір нестабільні — результат приблизний.') : null,
      r.confidence < 0.35 ? h('p', { class: 'im-warn' }, 'Темп визначено ненадійно (можливий змінний темп або подвоєння/половинення). Перевірте BPM на слух і виправте.') : null,
      h('div', { class: 'im-row' }, h('label', { for: 'im-bar' }, 'Такт'), Object.assign(sel, { id: 'im-bar' })),
      h('p', { class: 'im-note' }, '★ — репрезентативний такт: найчастіший патерн (при рівності — найближчий до решти).'),
      preview,
      h('div', { class: 'im-row' }, playBtn, h('button', { type: 'button', class: 'st-btn', disabled: set.size >= MAX_SET, onclick: () => { set.add(bar); paintSet(); } }, '＋ До набору'), setInfo),
      r.swing >= 8 ? h('label', { class: 'im-check' }, swingBox, `Застосувати swing ${r.swing}% (зсуне непарні 16-ті)`) : null,
      h('p', { class: 'im-h' }, `Оригінал (A/B, лише за натисканням; лише обраний фрагмент ${fmtT(segA)}–${fmtT(segB)})`), audio,
      h('label', { class: 'im-check' }, loopBox, '🔁 Повторювати фрагмент'),
      h('p', { class: 'im-h' }, 'Збереження'),
      nameIn, msg,
      h('div', { class: 'im-actions' },
        h('button', { type: 'button', class: 'st-btn', onclick: () => { stopPlayback(); go('segment'); } }, 'Інший фрагмент'),
        saveSet, saveAll,
        h('button', { type: 'button', class: 'st-btn primary', onclick: () => save('one', msg) }, 'Зберегти')),
      h('p', { class: 'im-note' }, 'Лише для особистого навчання; файл не залишає пристрій. Зберігається тільки патерн.'));
  }

  async function togglePlay(): Promise<void> {
    if (!audioSupported()) return;
    if (!engine) { engine = new StudioEngine(() => bars[bar] ?? bars[0], mix, () => []); }
    if (engine.playing) { engine.stop(); if (playBtn) playBtn.textContent = '▶ Грати патерн'; return; }
    deps.stopMain();
    audioEl?.pause();
    engine.setBpm(bpm);
    if (await engine.start() && playBtn) playBtn.textContent = '■ Стоп';
  }

  function save(mode: 'one' | 'set' | 'all', msg: HTMLElement): void {
    if (!res) return;
    const batch = mode !== 'one';
    let idx = mode === 'set' ? [...set].sort((a, b) => a - b).slice(0, MAX_SET) : [bar];
    let dropped = 0;
    if (mode === 'all') {
      const uniq = dedupeConsecutive(bars);
      idx = uniq.slice(0, MAX_ALL);
      dropped = bars.length - idx.length;
    }
    const room = roomLeft();
    if (!room) { msg.textContent = 'Досягнуто ліміт власних пресетів (200). Видаліть зайві.'; return; }
    const base = name.trim() || nextImportName();
    const taken = new Set<string>();
    const items = idx.map((i, k) => {
      const meta: ImportMeta = { method: 'dsp', bpm, confidence: Math.round(res!.confidence * 100) / 100, swing: res!.swing, bars: bars.length, bar: i + 1, skipped };
      let n = batch && idx.length > 1 ? `${base} · такт ${i + 1}` : base;
      if (taken.has(n)) n = `${n} (${k + 1})`;
      taken.add(n);
      return makePreset(n, bars[i], bpm, meta);
    });
    stopPlayback();
    const saved = savePresets(items);
    if (!saved.length) { msg.textContent = 'Не вдалося зберегти.'; return; }
    if (mode === 'all') announce(`Збережено ${saved.length} пресетів, пропущено ${dropped} (порожні/однакові/понад ${MAX_ALL})`);
    deps.onSaved(saved, useSwing && res ? res.swing : null);
    void close();
  }

  // ---------- Рендер ----------
  function render(): void {
    steps.replaceChildren(...STEPS.map(([s, t], i) => h('span', { 'aria-current': s === step ? 'step' : undefined }, `${i + 1}. ${t}${i < STEPS.length - 1 ? ' ›' : ''}`)));
    const v = step === 'file' ? viewFile() : step === 'segment' ? viewSegment() : step === 'analyze' ? viewAnalyze() : viewResult();
    body.replaceChildren(v);
    body.scrollTop = 0;
  }
  render();
  (body.querySelector('button') as HTMLElement | null)?.focus();
}
