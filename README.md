# DnB Drum Studio

Mobile-first драм-секвенсор: навігатор пресетів зліва, редактор патернів, власні пресети, експорт/імпорт. Без бекенду, офлайн (service worker). Інтерфейс українською, темна тема.

Докладніше: [docs/studio.md](docs/studio.md).

## Розробка
```
npm install
npm run dev        # локальний сервер
npm run build      # typecheck + збірка у dist/
```
Сайт публікується як статика під `base` із `vite.config.ts` (`/drum/`).

## Ліцензія
Проєкт поширюється за **GNU AGPL-3.0-or-later** (файл [LICENSE](LICENSE)), бо використовує `superdough` зі Strudel (AGPL). Вихідний код: https://github.com/slonofanya/drum. Strudel: https://strudel.cc. Сторонні пакети — у [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).

## Приватність і мережа
Мережа не потрібна, доки в пресеті немає Strudel-треку із семпловим звуком (`cp`, `rim`, `tom`…). Тоді після першого запуску відтворення браузер завантажує семпли з GitHub (`tidalcycles/dirt-samples`), тому хост бачить IP-адресу. Код ніколи не надсилається назовні. Синтезаторні звуки (`sine`, `sawtooth`…) працюють офлайн.
