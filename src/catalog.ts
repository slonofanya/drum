// Єдиний каталог усіх посилань drum. Новий експеримент чи можливість додається лише тут:
// його показують і /drum/links/, і /drum/lab/ (пункти з `letter`).
export type Group = 'studio' | 'lab' | 'features' | 'docs';

export interface CatalogItem {
  id: string;
  group: Group;
  name: string;
  description: string;
  /** Шлях відносно BASE_URL або повна https-адреса. */
  href: string;
  /** Посилання на демо — лише там, де демо вмикається URL-параметром. */
  demo?: string;
  /** Як увімкнути демо, якщо URL-параметра немає. */
  demoNote?: string;
  status: 'готово' | 'PoC';
  /** Дата додавання (YYYY-MM-DD, з git-історії). */
  added: string;
  /** Літера лабораторного варіанта. */
  letter?: string;
  tech?: string;
}

export const GROUPS: { id: Group; label: string }[] = [
  { id: 'studio', label: 'Студія' },
  { id: 'lab', label: 'Лабораторія' },
  { id: 'features', label: 'Можливості Студії' },
  { id: 'docs', label: 'Документація' },
];

const REPO = 'https://github.com/slonofanya/drum';
const doc = (id: string, name: string, path: string, description: string, added: string): CatalogItem =>
  ({ id, group: 'docs', name, description, href: `${REPO}/blob/main/${path}`, status: 'готово', added });

export const CATALOG: CatalogItem[] = [
  { id: 'studio', group: 'studio', name: 'DnB Drum Studio', href: '', status: 'готово', added: '2026-12-19',
    description: 'Драм-секвенсор: навігатор пресетів, редактор патернів, власні пресети, працює офлайн.' },

  { id: 'lab-a', group: 'lab', letter: 'A', name: 'Тримай ритм', href: 'lab/a/', demo: 'lab/a/?demo=1', status: 'PoC', added: '2026-12-20',
    description: 'Граєш у такт метроному, а часова шкала показує кожен удар точкою: раніше чи пізніше за долю.',
    tech: 'Власний детектор онсетів spectral-flux в AudioWorklet (FFT 1024, адаптивний поріг median + k·MAD).' },
  { id: 'lab-b', group: 'lab', letter: 'B', name: 'Зіграй патерн', href: 'lab/pattern/', status: 'PoC', added: '2026-12-20',
    description: 'Відтворюєш 16-кроковий патерн, а сітка порівнює очікувані й зіграні удари з підсумковим звітом.',
    demoNote: 'Демо: кнопка «Демо-режим» унизу сторінки.',
    tech: 'RMS-огинаюча з AnalyserNode і піковий детектор з адаптивним порогом, без бібліотек.' },
  { id: 'lab-c', group: 'lab', letter: 'C', name: 'Сесія й прогрес', href: 'lab/c/', status: 'PoC', added: '2026-12-20',
    description: 'Коротка сесія з метрономом, після якої видно аналітику точності й прогрес між сесіями.',
    demoNote: 'Демо: вкладка сесії, кнопка «Demo».',
    tech: 'Meyda для ознак сигналу та власний пошук піків (peak picking) для онсетів.' },
  { id: 'lab-d', group: 'lab', letter: 'D', name: 'Гра', href: 'lab/listen-game/', status: 'PoC', added: '2026-12-20',
    description: 'Гра за очки й рекорди: хайвей із падаючими нотами або нотний стан ударних із курсором; без мікрофона — клавіші K S H.',
    demoNote: 'Демо: кнопка «Демо» на першому екрані.',
    tech: 'Багатосмуговий детектор онсетів на чистому Web Audio, без залежностей.' },
  { id: 'lab', group: 'lab', name: 'Сторінка лабораторії', href: 'lab/', status: 'готово', added: '2026-12-21',
    description: 'Лише експерименти A–D з описом ідеї та технології кожного.' },

  { id: 'code', group: 'features', name: 'Код Strudel', href: '?open=code', status: 'готово', added: '2026-12-20',
    description: 'Патерн як код Strudel, синхронний із сіткою в обидва боки. Посилання одразу розгортає панель коду.' },
  { id: 'import', group: 'features', name: 'Імпорт з треку', href: '?open=import', status: 'готово', added: '2026-12-21',
    description: 'Барабанний патерн з аудіофайлу, аналіз лише в браузері. Посилання одразу відкриває лист імпорту.' },
  { id: 'wakelock', group: 'features', name: 'Екран не гасне', href: '', status: 'готово', added: '2026-12-20',
    description: 'Під час відтворення в Студії екран не вимикається (wake lock). Вмикається сам.' },
  { id: 'json', group: 'features', name: 'Експорт / імпорт JSON', href: '', status: 'готово', added: '2026-12-19',
    description: 'Перенесення власних пресетів і налаштувань файлом. У Студії: меню ⋯ → «Експорт JSON» / «Імпорт JSON…».' },
  { id: 'mutesolo', group: 'features', name: 'M / S у сітці', href: '', status: 'готово', added: '2026-12-25',
    description: 'Mute і solo кнопками ліворуч від назви кожної доріжки в сітці Студії.' },

  doc('doc-studio', 'Студія', 'docs/studio.md', 'Інтерфейс, дані, код Strudel, імпорт з треку.', '2026-12-19'),
  doc('doc-lab', 'Лабораторія', 'docs/lab.md', 'Як влаштовані варіанти A–D і їхні обмеження.', '2026-12-20'),
  doc('doc-third', 'Сторонні пакети', 'docs/THIRD_PARTY.md', 'Залежності та їхні ліцензії.', '2026-12-19'),
  doc('doc-readme', 'README', 'README.md', 'Огляд проєкту й розробка.', '2026-12-19'),
  { id: 'repo', group: 'docs', name: 'Репозиторій', href: REPO, status: 'готово', added: '2026-12-06',
    description: 'Увесь вихідний код (AGPL-3.0-or-later).' },
];

export const isExternal = (href: string): boolean => href.startsWith('https://');
