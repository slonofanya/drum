# Розгортання на власному сервері

Сайт — статика, яку віддає nginx із `/var/www/drum/drum`. База даних — файл SQLite, API — маленький Node-сервер на `127.0.0.1:8789`. Потрібен Node 24 (вбудований `node:sqlite`), додаткових пакетів для API немає.

> **Не відкривайте `/drum/api/` назовні** — ні через публічний тунель, ні через Tailscale Funnel. API не має паролів: доступ мають лише процеси сервера та ваші пристрої в tailnet.

Команди виконуються з кореня репозиторію під звичайним користувачем (не root), крім позначених `sudo`.

## 1. Сайт
```
npm ci
npm run build
sudo cp -r dist/. /var/www/drum/drum/
```

## 2. API
```
mkdir -p ~/.local/lib/drum-api ~/.config/systemd/user
cp server/*.mjs ~/.local/lib/drum-api/
sed "s|^ExecStart=NODE |ExecStart=$(command -v node) |" deploy/drum-api.service > ~/.config/systemd/user/drum-api.service
systemctl --user daemon-reload
systemctl --user enable --now drum-api
loginctl enable-linger "$USER"      # щоб API працював без відкритої сесії (може знадобитися sudo)
curl http://127.0.0.1:8789/drum/api/health
```
Очікувана відповідь: `{"ok":true,"app":"drum"}`. База створюється тут: `~/.local/share/drum/drum.db` (права 0600). Інший шлях — змінна `DRUM_DB`, інший порт — `DRUM_PORT`.

## 3. nginx
`allow 127.0.0.1` пропускає лише запити, які приходять на nginx із самого сервера, — так працює `tailscale serve`, що термінує HTTPS і проксіює на `127.0.0.1`. Перевірте, що у вас саме така схема: якщо перед nginx стоїть інший локальний проксі або тунель, який приймає запити з інтернету, вони теж виглядатимуть локальними.

Додайте вміст `deploy/nginx-drum-api.conf` у блок `server` сайту, тоді:
```
sudo nginx -t && sudo systemctl reload nginx
```

## 4. Перевірка
- З пристрою в tailnet (HTTPS-адреса): `/drum/api/health` відповідає `{"ok":true,…}`; у `/drum/links/` блок «Дані» показує «Синхронізовано».
- З публічної адреси: `/drum/api/health` відповідає **403**.

HTTP- і HTTPS-адреси мають окремі `localStorage`; кожна синхронізується лише там, де доступний API.

## Резервна копія
```
node ~/.local/lib/drum-api/backup.mjs                  # поруч із базою
node ~/.local/lib/drum-api/backup.mjs /шлях/до/копії.db
```
Копіювати `drum.db` вручну під час роботи не варто: частина даних може бути у файлі `-wal`.

## Відновлення
```
systemctl --user stop drum-api
cp /шлях/до/копії.db ~/.local/share/drum/drum.db
rm -f ~/.local/share/drum/drum.db-wal ~/.local/share/drum/drum.db-shm
chmod 600 ~/.local/share/drum/drum.db
systemctl --user start drum-api
```
Під час наступного відкриття сторінки браузер знову надішле всі свої записи, тож зроблене після копії повернеться з пристроїв, де воно ще є.

## Оновлення
Повторіть кроки 1 і 2 (копіювання `server/`), потім `systemctl --user restart drum-api`.

## Вимкнення
```
systemctl --user disable --now drum-api
```
Приберіть `location` з nginx і перезавантажте його. Застосунок перейде в локальний режим; файл бази не видаляйте.
