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
