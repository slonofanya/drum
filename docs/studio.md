# DnB Drum Studio

Код: `src/studio/`.

- `engine.ts` — власний рушій: один `AudioContext` (створюється/відновлюється після жесту), `setInterval` 25 мс з вікном 100 мс, відлік від `currentTime`, при відставанні кроки пропускаються без накопичення. Голоси синтезуються (kick 160→52→38 Гц, snare triangle + bandpass-шум, ghost ~22 %, closed hat HP 7600 Гц ~50 мс, ride/open hat BP+HP ~240 мс) → `DynamicsCompressorNode` → master 0.8.
- `presets.ts` — 36 вбудованих пресетів, дерево, пошук (регістр і діакритика ігноруються, число = BPM ±5).
- `store.ts` — `drum:studio:v1`; `userPresets.ts` — `drum:studio:presets:v1`, експорт/імпорт (1 МБ, до 200 пресетів, суворе валідування).
- `ui.ts`, `studio.css` — інтерфейс; студія завжди темна.

Один активний звук: старт студії зупиняє метроном (`audio/arbiter.ts`) і навпаки; зміна сторінки зупиняє студію. Strudel не використовується: ліцензія AGPL-3.0 і семпли з мережі.
