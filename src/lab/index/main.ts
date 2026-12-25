import './style.css';

interface Variant { id: string; name: string; path: string; ux: string; tech: string; demo?: string }

const BASE = import.meta.env.BASE_URL;

const VARIANTS: Variant[] = [
  { id: 'A', name: 'Тримай ритм', path: 'lab/a/', demo: '?demo=1',
    ux: 'Граєш у такт метроному, а часова шкала показує кожен удар точкою: раніше чи пізніше за долю.',
    tech: 'Власний детектор онсетів spectral-flux в AudioWorklet (FFT 1024, адаптивний поріг median + k·MAD).' },
  { id: 'B', name: 'Зіграй патерн', path: 'lab/pattern/',
    ux: 'Відтворюєш 16-кроковий патерн, а сітка порівнює очікувані й зіграні удари з підсумковим звітом.',
    tech: 'RMS-огинаюча з AnalyserNode і піковий детектор з адаптивним порогом, без бібліотек.' },
  { id: 'C', name: 'Сесія й прогрес', path: 'lab/c/',
    ux: 'Коротка сесія з метрономом, після якої видно аналітику точності й прогрес між сесіями.',
    tech: 'Meyda для ознак сигналу та власний пошук піків (peak picking) для онсетів.' },
  { id: 'D', name: 'Гра', path: 'lab/listen-game/',
    ux: 'Гра за очки й рекорди: хайвей із падаючими нотами або нотний стан ударних із курсором; без мікрофона — клавіші K S H.',
    tech: 'Багатосмуговий детектор онсетів на чистому Web Audio, без залежностей.' },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};

const app = document.getElementById('app')!;
app.append(
  el('a', { class: 'back', href: BASE }, '← Studio'),
  el('h1', {}, 'Лабораторія'),
  el('p', { class: 'mut' }, 'Експериментальні варіанти «Слухай» — прототипи розпізнавання ударів.'),
  el('div', { class: 'note small' }, 'Мікрофон працює лише по HTTPS/localhost.'),
  ...VARIANTS.map((v) => {
    const actions = el('div', { class: 'actions' }, el('a', { class: 'btn primary', href: BASE + v.path }, 'Відкрити'));
    if (v.demo) actions.append(el('a', { class: 'btn', href: BASE + v.path + v.demo }, 'Демо-режим'));
    return el('section', { class: 'card' },
      el('h2', {}, `${v.id} · ${v.name}`, el('span', { class: 'badge' }, 'PoC')),
      el('p', {}, el('b', {}, 'Ідея: '), v.ux),
      el('p', { class: 'mut small' }, el('b', {}, 'Технологія: '), v.tech),
      actions);
  }),
);
