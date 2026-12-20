# Сторонні залежності (production)

Перевірено `npx license-checker --production`. Усі сумісні з AGPL-3.0-or-later. Проєкт — AGPL-3.0-or-later (див. `LICENSE`).

| Пакет | Ліцензія | Навіщо |
|---|---|---|
| superdough 1.4.0 (Strudel, https://strudel.cc) | AGPL-3.0-or-later | звуковий рушій кастомних Strudel-треків (лише голос; планує наш рушій) |
| nanostores | MIT | залежність superdough |
| @codemirror/view, state, commands, language, autocomplete*, lint*, lang-javascript | MIT | редактор коду |
| @lezer/*, style-mod, w3c-keyname, crelt, @marijn/find-cluster-break | MIT | залежності CodeMirror |
| meyda 5.6.3 (lab/c, lazy-чанк) | MIT | `amplitudeSpectrum` для детектора ударів у PoC «Слухай» варіант C; підвантажується лише на сторінці `/lab/c/` через `import('meyda')`; чанк ≈16 КБ мін. (≈5 КБ gzip) |

`*` — транзитивно.

Рішення спайку: `@strudel/codemirror` не використовується (тягне core/draw/transpiler/vim/emacs); редактор — «голий» CodeMirror 6. Розбір коду — власний (`src/studio/code/parse.ts`), без `eval` і без `@strudel/transpiler`.

Семпли (`cp`, `rim`…) завантажуються з GitHub `tidalcycles/dirt-samples` лише коли в пресеті є семпловий трек.

## Lab, варіант B («Зіграй патерн»)

Сторонніх залежностей немає; весь код (`src/lab/pattern/*`) власний, AGPL-3.0-or-later. Лише Web Audio API / `AnalyserNode` браузера.

## Lab, варіант A («Тримай ритм»)

Lab A (`/drum/lab/a/`): без нових залежностей — власний код (FFT, детектор, UI), AGPL-3.0-or-later.
