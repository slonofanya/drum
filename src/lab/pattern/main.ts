import './styles.css';
import { h } from '../../dom';
import { BPM_MAX, BPM_MIN, BUILTIN, TRACKS, TRACK_LABEL, clampBpm, matches, type Preset, type TrackId } from '../../studio/presets';
import { calibrationView } from './calibration';
import { insecure, micError } from './detector';
import { reportView } from './report';
import { startSession, type SessionCfg } from './session';
import { addHistory, clearAll, getCalib, getHistory, setCalib } from './storage';
import { initSync } from '../../sync';
import { onRemote } from '../../sync/signal';

const app = document.getElementById('app')!;
const seedParam = Number(new URLSearchParams(location.search).get('seed'));
const seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : 42;

const st = {
  preset: BUILTIN[0] as Preset, track: 'snare' as TrackId, bpm: clampBpm(BUILTIN[0].bpm), bars: 4,
  ghostExpect: false, headphones: false, query: '',
};
let cleanup: (() => void) | null = null;

function show(...nodes: (HTMLElement | null)[]): void {
  cleanup?.(); cleanup = null;
  app.replaceChildren(
    h('header', { class: 'hd' }, h('h1', {}, 'Зіграй патерн'), h('small', {}, 'Лабораторія · варіант B · RMS на головному потоці')),
    ...nodes.filter((n): n is HTMLElement => !!n));
  window.scrollTo(0, 0);
}

const density = (p: Preset, t: TrackId): number => p.tracks[t].reduce((a, b) => a + b, 0);

function setup(err = ''): void {
  const calib = getCalib();
  const list = h('select', { 'aria-label': 'Пресет', class: 'inp', size: 1 }) as HTMLSelectElement;
  const fill = (): void => {
    const items = BUILTIN.filter((p) => matches(p, st.query));
    if (!items.includes(st.preset) && items.length) st.preset = items[0];
    list.replaceChildren(...items.map((p) => { const o = h('option', { value: p.id }, `${p.name} · ${p.bpm}`); o.selected = p === st.preset; return o; }));
  };
  fill();
  list.onchange = () => { st.preset = BUILTIN.find((p) => p.id === list.value)!; st.bpm = clampBpm(st.preset.bpm); setup(); };
  const search = h('input', { class: 'inp', type: 'search', placeholder: 'Пошук пресету…', value: st.query, 'aria-label': 'Пошук' }) as HTMLInputElement;
  search.oninput = () => { st.query = search.value; fill(); };

  const chips = h('div', { class: 'chips' }, ...TRACKS.map((t) => h('button', {
    class: 'chip' + (t === st.track ? ' on' : ''), 'aria-pressed': t === st.track ? 'true' : 'false',
    onclick: () => { st.track = t; setup(); },
  }, TRACK_LABEL[t])));
  const n = density(st.preset, st.track);
  const warn = n === 0 ? 'У цьому пресеті доріжка порожня — оберіть іншу.' : n > 8 ? 'Щільна доріжка — детекція менш надійна (RMS розрізняє лише час, не тембр).' : '';

  const bpm = h('input', { type: 'range', min: BPM_MIN, max: BPM_MAX, value: st.bpm, 'aria-label': 'BPM' }) as HTMLInputElement;
  const bpmOut = h('output', {}, String(st.bpm));
  bpm.oninput = () => { st.bpm = clampBpm(+bpm.value); bpmOut.textContent = String(st.bpm); };
  const bars = h('input', { type: 'number', min: 1, max: 8, value: st.bars, class: 'inp num', 'aria-label': 'Тактів у циклі' }) as HTMLInputElement;
  bars.onchange = () => { st.bars = Math.min(8, Math.max(1, Math.round(+bars.value || 4))); bars.value = String(st.bars); };
  const tol = h('input', { type: 'range', min: 20, max: 80, value: calib.tolMs, 'aria-label': 'Допуск, мс' }) as HTMLInputElement;
  const tolOut = h('output', {}, `±${calib.tolMs} мс`);
  tol.oninput = () => { setCalib({ tolMs: +tol.value }); tolOut.textContent = `±${tol.value} мс`; };
  const toggle = (label: string, on: boolean, f: (v: boolean) => void): HTMLElement => {
    const cb = h('input', { type: 'checkbox', checked: on }) as HTMLInputElement;
    cb.onchange = () => f(cb.checked);
    return h('label', { class: 'tgl' }, cb, h('span', {}, label));
  };

  const bad = insecure();
  const hist = getHistory().slice().reverse();
  show(
    err ? h('div', { class: 'card err', role: 'alert' }, err, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => run(false) }, 'Спробувати ще'), h('button', { class: 'btn primary', onclick: () => run(true) }, 'Демо-режим'))) : null,
    bad ? h('div', { class: 'card err', role: 'alert' },
      h('b', {}, 'Мікрофон недоступний на цій адресі. '),
      'Браузер дозволяє getUserMedia лише в захищеному контексті (HTTPS або localhost), а сайт відкрито через звичайний HTTP. Обхід: відкрийте сторінку через localhost (наприклад, SSH-тунель `ssh -L 5173:localhost:5173 …`) або через HTTPS-тунель. Скористайтеся демо-режимом, щоб побачити інтерфейс без мікрофона.') : null,
    h('section', { class: 'card' }, h('h2', {}, 'Пресет'), search, list,
      h('p', { class: 'hint' }, `Ви граєте доріжку, решта звучить як бекінг. Стиль: ${st.preset.style}.`)),
    h('section', { class: 'card' }, h('h2', {}, 'Ваша доріжка'), chips, warn ? h('p', { class: 'hint err' }, warn) : null,
      st.track === 'snare' ? toggle('Ghost-ноти: очікувати (за замовч. ігноруються)', st.ghostExpect, (v) => { st.ghostExpect = v; }) : null),
    h('section', { class: 'card' }, h('h2', {}, 'Темп і цикл'),
      h('label', { class: 'fld' }, h('span', {}, 'BPM'), bpm, bpmOut, h('button', { class: 'btn sm', onclick: () => { st.bpm = clampBpm(st.bpm / 2); setup(); } }, '½')),
      h('label', { class: 'fld' }, h('span', {}, 'Тактів (1 такт відліку)'), bars),
      h('label', { class: 'fld' }, h('span', {}, 'Допуск «зелений»'), tol, tolOut),
      toggle('Я в навушниках (інакше маскуємо власний звук 30 мс)', st.headphones, (v) => { st.headphones = v; }),
      h('p', { class: 'hint' }, 'Без навушників удар, що збігається з власним звуком у вікні ~30 мс, буде пропущено; краще навушники або мікрофон ближче до установки.')),
    !calib.calibrated ? h('p', { class: 'hint err' }, 'Калібрування не пройдено — застосовано дефолти. Пройдіть його для точності.') : null,
    h('div', { class: 'row sticky' },
      h('button', { class: 'btn primary', disabled: n === 0, onclick: () => run(false) }, '▶ Старт'),
      h('button', { class: 'btn', onclick: () => calibrate(false) }, 'Калібрування'),
      h('button', { class: 'btn', disabled: n === 0, onclick: () => run(true) }, 'Демо-режим')),
    hist.length ? h('section', { class: 'card' }, h('h2', {}, 'Історія'),
      h('ul', { class: 'hist-list' }, ...hist.map((x) => h('li', {}, `${x.date.slice(0, 16).replace('T', ' ')} · ${x.presetId}/${x.track} · ${x.bpm} BPM · ${x.hitPct}% · ${x.meanMs >= 0 ? '+' : ''}${Math.round(x.meanMs)} мс · σ ${Math.round(x.sigmaMs)}`))),
      h('button', { class: 'btn', onclick: eraseAll }, 'Стерти все')) : null,
    h('p', { class: 'hint foot' }, 'Звук обробляється лише в браузері: не записується й нікуди не надсилається.'),
  );
}

const eraseAll = (): void => {
  if (!confirm('Стерти все? Історію буде стерто на всіх пристроях, що синхронізуються з базою, калібрування — на цьому.')) return;
  clearAll();
  setup();
};

function calibrate(demo: boolean): void {
  const v = calibrationView(demo, () => setup());
  show(v.el, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => calibrate(!demo) }, demo ? 'Реальний мікрофон' : 'Демо-калібрування')));
  cleanup = v.destroy;
}

function run(demo: boolean): void {
  const cfg: SessionCfg = { preset: st.preset, track: st.track, bpm: st.bpm, bars: st.bars, ghostExpect: st.ghostExpect, headphones: st.headphones, demo, seed, calib: getCalib() };
  const s = startSession(cfg, (r) => {
    const bpmNow = cfg.bpm;
    show(reportView(r.summary, r.note + (demo ? ' (демо-дані, не мікрофон)' : ''), {
      again: () => run(demo),
      save: () => addHistory({
        date: new Date().toISOString(), presetId: cfg.preset.id, track: cfg.track, bpm: bpmNow, hitPct: r.summary.hitPct,
        meanMs: r.summary.meanMs, sigmaMs: r.summary.sigmaMs, g: r.summary.green, y: r.summary.yellow, r: r.summary.red, extra: r.summary.extra, flams: r.summary.flams,
      }),
      clear: eraseAll,
      back: () => setup(),
    }));
  }, (e) => setup(micError(e)));
  show(s.el);
  cleanup = s.stop;
}

initSync();
onRemote(() => { if (app.querySelector('.row.sticky')) setup(); }); // лише екран налаштувань
setup();
