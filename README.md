# HH Vacancy Tracker

Личный трекер вакансий с hh.ru: собирает результаты поисковой выдачи по сохранённым «парсерам» (поисковым запросам), показывает вакансии в таблице и хранит **свой** статус и заметку для каждой вакансии в каждом парсере.

- Один пользователь, вход по паролю из `.env` (сессия в HttpOnly-cookie, CSRF-токен).
- Парсер = запрос поиска hh.ru: `text`, регион, зарплата, график, опыт, дополнительные параметры, глубина (страниц на прогон), интервал, лимит новых вакансий за прогон, стоп-слова и чёрный список работодателей.
- Планировщик запускает сбор по расписанию (интервал из настроек), плюс кнопка «Запустить сбор» в интерфейсе.
- Одна вакансия хранится один раз; статус и заметка живут в связи `parser_vacancies` и независимы у каждого парсера. Сборщик никогда не перезаписывает статусы и заметки.
- Слаг парсера (латиница/цифры/дефис) уникален; при смене слага старый адрес редиректит на новый (`GET /api/slugs/:slug` отдаёт `{ kind: 'redirect', slug }`).
- Удаление парсера удаляет его связи и заметки, но не сами вакансии, которые используются другими парсерами.
- Время в БД — UTC, в интерфейсе — Europe/Moscow.
- Бэкап SQLite в `BACKUP_DIR` (хранится `BACKUP_KEEP` штук).

## Стек

- Backend: Node.js 22, Fastify 5, Drizzle ORM + better-sqlite3, zod, undici, cheerio (разбор HTML выдачи), pino, croner.
- Frontend: Vue 3 + Vite, PrimeVue 5 (тема Aura), Pinia, vue-router.
- Общий пакет `@hh/shared`: статусы, zod-схемы, константы (User-Agent по умолчанию, лимиты).
- Тесты: Vitest (сеть замокана, к hh.ru не ходим).
- Деплой: Docker Compose (app + Caddy с автоматическим HTTPS).

## Структура

```
packages/
  shared/   @hh/shared — общие типы, статусы, zod-схемы
  server/   @hh/server — Fastify API, сборщик, БД, планировщик
    src/
      routes/     HTTP-роуты (/api/...)
      services/   collector, parsers, vacancies, settings, parser-test, fetcher, парсер выдачи
      db/         schema.ts, client.ts, seed.ts
    tests/        vitest-тесты (helpers с HTML-фикстурами выдачи hh)
    drizzle/      SQL-миграции
  web/      @hh/web — Vue SPA (собирается в packages/web/dist, раздаётся сервером)
Dockerfile, docker-compose.yml, Caddyfile, .env.example
```

## Быстрый старт (Docker Compose)

```bash
cp .env.example .env
# отредактируйте APP_PASSWORD, SESSION_SECRET (>=16 символов), DOMAIN
docker compose up --build -d
docker compose logs -f app
```

- Приложение доступно только через Caddy, порт 8000 наружу не публикуется.
- Для проверки на localhost оставьте `DOMAIN=localhost` — Caddy выпустит внутренний сертификат (браузер попросит принять его).
- Для продакшена на VPS укажите реальный домен в `DOMAIN` (A-запись на IP VPS, порты 80/443 открыты), Caddy сам получит сертификат Let's Encrypt.
- Данные (SQLite и бэкапы) лежат в volume `hh-data` (`/data` в контейнере).
- Порты Caddy снаружи задаются `HTTP_PORT`/`HTTPS_PORT` (по умолчанию 80/443). Если 80/443 на машине заняты, в `.env` укажите `HTTP_PORT=8080` и `HTTPS_PORT=8443` — сайт откроется на `https://localhost:8443` (http://localhost:8080 редиректит туда же). На VPS эти переменные не нужны.

### Деплой на VPS (Timeweb) рядом с другим сайтом
Порт 8000 приложения наружу не публикуется (в compose только `expose`), поэтому уже работающий на хосте сервис на `:8000` не мешает. Наружу смотрят только порты Caddy (`HTTP_PORT`/`HTTPS_PORT`, по умолчанию 80/443).

1. Проверить, что 80/443 свободны: `ss -ltnp | grep -E ':(80|443)\b'`.
2. Установить Docker и compose-плагин, если ещё нет: `curl -fsSL https://get.docker.com | sh`.
3. В каталоге проекта: `cp .env.example .env`, задать `APP_PASSWORD`, `SESSION_SECRET` (`openssl rand -base64 32`) и `DOMAIN` — поддомен с A-записью на IP VPS (например `hh.example.ru`). `HTTP_PORT`/`HTTPS_PORT` не задавать. `USER_AGENT` оставить по умолчанию (браузерный Chrome).
4. Открыть в файрволе Timeweb (и `ufw`, если включён) 80/tcp и 443/tcp (+443/udp для HTTP/3). Порт 8000 открывать не нужно.
5. `docker compose up -d --build && docker compose logs -f app`, затем открыть `https://<DOMAIN>`: Caddy сам получит сертификат Let's Encrypt. Нет своего домена — можно взять `hh.<IP>.sslip.io` (A-запись уже есть).
6. Обновление: `git pull && docker compose up -d --build` (данные в volume `hh-data` сохраняются).

Если 80/443 заняты существующим веб-сервером (nginx и т. п.), Caddy не запускаем, а проксируем через него. На сервере создать `docker-compose.override.yml`:
```yaml
services:
  app:
    ports:
      - '127.0.0.1:8010:8000'
```
и поднимать только приложение: `docker compose up -d --build app`. Важно: обычный `docker compose up -d` в этом случае тоже попытается поднять Caddy на 80 и будет конфликтовать с nginx — всегда указывайте сервис `app`.

В nginx добавить vhost для поддомена (файл в `/etc/nginx/sites-available/` + симлинк в `sites-enabled`, затем `nginx -t && systemctl reload nginx`):
```nginx
server {
    listen 80;
    server_name hh.example.ru;

    location / {
        proxy_pass http://127.0.0.1:8010;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Сертификат: `apt-get install -y certbot python3-certbot-nginx && certbot --nginx -d hh.example.ru` (порт 443 должен быть открыт). В `.env` при этом `DOMAIN` не нужен, `COOKIE_SECURE=true` остаётся.

### Запуск через pm2 (без Docker и Caddy)
Приложение слушает только `127.0.0.1:8010`, наружу отдаёт nginx (vhost выше). Конфиг — `ecosystem.config.cjs` в корне.

1. Node.js 20+: `node -v`; если нет — `curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs`.
2. В корне репозитория: `npm ci && npm run build` (shared → web → server; миграции применяются при старте сами).
3. `.env`: `APP_PASSWORD`, `SESSION_SECRET`, `COOKIE_SECURE=true`. Остальное задаёт `ecosystem.config.cjs` (`PORT=8010`, `HOST=127.0.0.1`, `DATABASE_PATH=./data/hh.db`, `MIGRATIONS_DIR=./packages/server/drizzle`, `WEB_DIST_DIR=./packages/web/dist`). `DOMAIN`, `HTTP_PORT`, `HTTPS_PORT` не нужны.
4. `sudo npm install -g pm2 && pm2 start ecosystem.config.cjs && pm2 startup` (выполнить выведенную команду systemd) `&& pm2 save`.
5. Проверка: `pm2 status`, `pm2 logs hh-tracker`, `curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8010/health`.
6. Обновление: `git pull && npm ci && npm run build && pm2 restart hh-tracker`.

Данные — в `./data/hh.db`, бэкапы — в `./data/backups`. Инстанс всегда один: SQLite и планировщик не рассчитаны на несколько процессов. Если раньше поднимался Docker-вариант — `docker compose down` перед запуском pm2.


### Доступ к интерфейсу
1. Открыть `https://localhost:8443` (или `https://<DOMAIN>` на VPS). Сертификат локальный самоподписанный — принять предупреждение браузера (в Linux корневой CA Caddy уже добавлен в системное хранилище).
2. Войти по паролю `APP_PASSWORD` из `.env`.

### Если контейнер не может достучаться до hh.ru (Connect Timeout)
Обычно это MTU: если на хосте поднят WireGuard/VPN (`wg0`, MTU 1420), а Docker-сеть отдаёт MSS под 1500, то TCP-соединение устанавливается, но большие ответы hh.ru зависают. В `docker-compose.yml` для сети по умолчанию задан MTU 1380 — если сеть пересоздавали вручную, перезапустите `docker compose down && docker compose up -d`. Проверка из контейнера:
```bash
docker compose exec app node -e "fetch('https://krasnodar.hh.ru/',{signal:AbortSignal.timeout(10000)}).then(r=>console.log(r.status))"
```

### Если `npm ci` в сборке падает с `ETIMEDOUT`
Канал до `registry.npmjs.org` бывает медленным, и дефолтных таймаутов npm не хватает. Что уже сделано в репозитории:
- корневой `.npmrc` с увеличенными таймаутами и ретраями (`fetch-timeout`, `fetch-retries`, `maxsockets`) — он копируется в образ и применяется при `npm ci`;
- кэш npm вынесен в BuildKit cache-mount (`RUN --mount=type=cache,target=/root/.npm`): если сборка оборвалась, повторный `docker compose build` докачивает только недостающее, а не всё заново;
- `npm_config_nodedir=/usr/local` — `better-sqlite3` при необходимости собирается из исходников без скачивания заголовков Node.

Если сеть до npmjs всё равно не тянет, укажите зеркало (например, `registry.npmmirror.com`):
```bash
NPM_REGISTRY=https://registry.npmmirror.com docker compose build app
```
Другие варианты: повторить `docker compose build app` (кэш уже частично заполнен), или выставить `NPM_REGISTRY=` в `.env`.

## Локальная разработка (без Docker)

Требуется Node.js >= 20.

```bash
npm ci                     # установка зависимостей всех workspace
cp .env.example .env       # локально можно COOKIE_SECURE=false
```

Запуск в двух терминалах:

```bash
npm run dev:server         # собирает @hh/shared и поднимает Fastify на http://localhost:8000
npm run dev:web            # Vite dev-сервер на http://localhost:5173 (проксирует /api и /health на 8000)
```

Прод-сборка и запуск одним процессом (сервер раздаёт статику из `packages/web/dist`):

```bash
npm run build
cd packages/server && WEB_DIST_DIR=../web/dist node dist/index.js
```

Демо-режим без обращения к hh.ru (создаёт парсер `demo` с фейковыми вакансиями):

```bash
DEMO_SEED=true npm run dev:server
```

## Команды

Все команды — из корня репозитория:

- `npm run build` — собрать shared → web → server.
- `npm run test` — собрать shared и прогнать Vitest (`packages/server`), сеть замокана.
- `npm run lint` — ESLint (flat config, `eslint.config.js`).
- `npm run format` — Prettier (`.prettierrc.json`).
- `npm run typecheck -w @hh/web` — vue-tsc по фронтенду.
- `npm run typecheck -w @hh/server` — tsc по серверу.
- `npm run db:generate` — сгенерировать миграцию Drizzle по `schema.ts`.
- `npm run seed` — залить демо-данные в БД (`DEMO_SEED=true`).
- `npm run start` — запустить собранный сервер (`packages/server/dist/index.js`).

## Переменные окружения

| Переменная | Обязательна | Описание |
| --- | --- | --- |
| `APP_PASSWORD` | да | Пароль входа в интерфейс |
| `SESSION_SECRET` | да | Секрет подписи cookie сессии, >= 16 символов |
| `PORT` / `HOST` | нет | По умолчанию `8000` / `0.0.0.0` |
| `DATABASE_PATH` | нет | Путь к SQLite, по умолчанию `./data/hh.db` |
| `COOKIE_SECURE` | нет | `true` по умолчанию; поставьте `false` для локального HTTP |
| `DEMO_SEED` | нет | `true` — создать демо-парсер с фейковыми вакансиями |
| `USER_AGENT` | нет | User-Agent для запросов к hh.ru (можно менять и в настройках UI) |
| `PROXY_URL` | нет | HTTP(S)-прокси для запросов к hh.ru |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | нет | Уведомления о новых вакансиях в Telegram |
| `BACKUP_DIR`, `BACKUP_KEEP` | нет | Куда и сколько хранить бэкапов SQLite |
| `MIGRATIONS_DIR`, `WEB_DIST_DIR` | нет | Переопределение путей к миграциям и статике |
| `LOG_LEVEL` | нет | Уровень pino, по умолчанию `info` |
| `DOMAIN` | нет | Домен для Caddy (используется только в docker-compose) |

## API (кратко)

Все `/api/*`, кроме `POST /api/auth/login`, требуют сессию; изменяющие запросы требуют заголовок `X-CSRF-Token` (значение cookie `hh_csrf`).

- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/parsers` → `{ items, collectionRunning, nextCollectionAt }`
- `POST /api/parsers`, `PUT /api/parsers/:id`, `DELETE /api/parsers/:id`
- `POST /api/parsers/:id/duplicate`, `PATCH /api/parsers/:id/enabled`
- `POST /api/parsers/:id/run`, `POST /api/parsers/test`
- `GET /api/parsers/:id/vacancies` — фильтры: `q`, `status` (повторяется), `sort`, `dateFrom`, `dateTo`, `hideIgnored`, `page`, `limit`
- `PATCH /api/parsers/:id/vacancies/:vacancyId` — `{ status?, note? }`
- `GET /api/slugs/:slug` → `{ kind: 'parser', item }` или `{ kind: 'redirect', slug }`
- `GET /api/runs?parserId&limit`, `GET /api/settings`, `PUT /api/settings`
- `GET /health` — проверка живости (без авторизации)

## Правила сборщика

- Данные берутся из HTML поисковой выдачи hh.ru (`/search/vacancy`) как обычным браузером: с задержками `delayMinSec`–`delayMaxSec` (настройки), ретраями и уважением `Retry-After`, без обхода капчи. Если hh вернул заглушку/капчу, прогон помечается `blocked`, интерфейс показывает предупреждение.
- Первый прогон парсера идёт с `date_from = now - 24h`, дальше — от `last_success_at` минус 3 минуты, `order_by=publication_time`.
- Одновременно выполняется только один сбор (single-flight); ручной запуск во время сбора получает 409.
- Детали вакансии (`/vacancy/{id}`) запрашиваются только для новых id и только если в сниппете не хватает полей.
- Дедупликация вакансий по hh-id; запись `parser_vacancies` создаётся для каждого парсера при первом появлении вакансии в его выдаче. Повторный сбор не перезаписывает `status` и `note`.
- Фильтры: стоп-слова, чёрный список работодателей; «скрыть Неинтересно и Отказ» — фильтр отображения, не удаление.

## Статусы вакансий

`new` Новая · `read` Прочитана · `applied` Отклик отправлен · `invited` Приглашение · `rejected` Отказ · `not_interested` Неинтересно.

Список статусов и подписи хранятся в одном месте — `packages/shared/src/statuses.ts` (реэкспорт из `@hh/shared`). Не дублируйте их в коде.

## Безопасность

- Секреты только в `.env` (не коммитится). `.gitignore` исключает `.env`, БД, бэкапы, `node_modules`, `dist`.
- Cookie сессии HttpOnly; `Secure` по умолчанию (`COOKIE_SECURE=false` только для локальной отладки).
- Rate limit на логин, CSRF-токен для изменяющих запросов.
- Наружу открыт только Caddy (80/443); приложение слушает 8000 только внутри compose-сети.

## Тесты

```bash
npm run test
```

Покрыто: валидация и уникальность слага + редирект старого слага, фильтры (стоп-слова, чёрный список), дедупликация вакансий, расчёт `date_from`, независимость статусов между парсерами, сохранение статусов и заметок при повторном сборе, парсинг выдачи и зарплат, ретраи/таймауты fetcher'а, single-flight блокировка.

После изменения логики сбора/парсинга обязательно запускайте `npm run test` и `npm run lint`.
