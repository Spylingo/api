# Spylingo API

Серверная часть Spylingo: NestJS + TypeORM (PostgreSQL) + Redis + Socket.IO. Пакет независимый, менеджер пакетов — **yarn**.

## Стек

- NestJS 11, TypeORM, PostgreSQL
- Redis: живое состояние игр и сессии (`express-session` + `connect-redis`)
- Socket.IO: единый шлюз `services/socket.gateway.ts`
- JWT + серверная сессия в httpOnly-cookie, есть гостевой вход
- Swagger: `http://localhost:4000/docs`
- Статус: `GET http://localhost:4000/health` (публичный; 200, если отвечают Postgres и Redis, иначе 503)

## Запуск

Docker (из папки `api`, `docker-compose.yml` лежит рядом): postgres, redis и API с логами в терминале и hot-reload.

```bash
cp .env.example .env.local   # заполните ключи, см. ниже
make docker                  # = docker compose up --build
make docker-bg               # то же в фоне; логи: make docker-logs
make docker-down             # остановить
```

Локально, без Docker для API (базы всё равно в Docker):

```bash
make db                      # postgres :5433, redis :6380
yarn install
make dev                     # = yarn start:dev, http://localhost:4000
```

Остальные цели (`make test`, `make migrate`, `make migration name=<Name>` и др.) смотрите в `api/Makefile`.

Миграции применяются автоматически при старте (`migrationsRun: true`).

## Переменные окружения (`.env.local`)

| Переменная | Описание |
| --- | --- |
| `PORT` | порт сервера (по умолчанию 4000) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL. В compose `DB_*` переопределяются |
| `REDIS_HOST`, `REDIS_PORT` | Redis. В compose переопределяются |
| `PUBLIC_KEY`, `PRIVATE_KEY` | ключи JWT, сгенерируйте свои |
| `SESSION_SECRET` | подпись cookie сессии (если пусто — `PRIVATE_KEY`) |
| `ADMIN_TOTP_KEY` | ключ шифрования TOTP-секретов админов (если не задан — берётся `PRIVATE_KEY`; смена ключа сбрасывает 2FA у всех) |
| `CLIENT_URL` | разрешённые origin для CORS через запятую (cookie требуют явный origin); сюда же origin админки (`admin/`, по умолчанию :3001) |
| `COOKIE_SECURE` | `true`, если сайт отдаётся по HTTPS |

Секреты не коммитьте.

## Скрипты

| Команда | Что делает |
| --- | --- |
| `yarn start:dev` | запуск в watch-режиме |
| `yarn build` / `yarn start:prod` | сборка и запуск `dist/main` |
| `yarn lint` / `yarn format` | ESLint (с автоисправлением) / Prettier |
| `yarn test` | юнит-тесты (jest, `*.spec.ts` в `src`) |
| `yarn test path/to/file.spec.ts` | один файл; `yarn test -t "name"` — по названию |
| `yarn test:e2e` | e2e-тесты (`test/jest-e2e.json`) |
| `yarn migration:run` / `migration:revert` | применить / откатить миграцию |
| `yarn migration:generate src/migrations/<Name>` | сгенерировать миграцию по изменениям сущностей |

Тестам не нужна база: сервисы тестируются с замоканными репозиториями.

## Структура

```
src/
  controllers/   HTTP-контроллеры
  services/      бизнес-логика, игра, сокеты, соцфункции
  modules/       модули Nest (экспортируются из modules/index.ts)
  entities/      сущности TypeORM
  dto/           DTO по ресурсам
  middleware/    guard авторизации
  migrations/    миграции и сид-данные
  data-source.ts конфигурация TypeORM
  main.ts        точка входа (Swagger, сессии, CORS)
images/          загруженные картинки, отдаются по /images
```

Для каждого ресурса есть связка `controllers/*.controller.ts`, `services/*.service.ts`, `modules/*.module.ts`. `main.ts` регистрирует все экспорты `modules/index.ts`, поэтому **новый модуль нужно экспортировать из этого файла**.

### Схема БД

`synchronize: false`. Любое изменение сущности требует новой миграции в `src/migrations`:

```bash
yarn migration:generate src/migrations/<Name>
```

### Реальное время и игра

- `services/socket.gateway.ts` — единственный Socket.IO-шлюз. Делегирует в `game.service.ts` (правила и состояние, ошибки через `GameError`), `social.service.ts` (друзья, уведомления), `socket.service.ts`, `redis.service.ts`.
- Обработчики отвечают `Ack`: `{ ok: true, ... }` или `{ ok: false, error }`.
- Состояние живых игр хранится в Redis, постоянные данные — в Postgres.
- `game.rules.ts` — чистые правила (раздача, механики, типы подсказок, турнир/коп/соло). `game.service.ts` применяет их в `mutate()`: одна блокировка на комнату, затем сохранение и рассылка.
- Режимы комнаты: `classic | tournament | translator | coop | solo`. Механики: `trap, dbl, safe, ciph, bet, part, icp`.
- Стикеры: `emote:send` ограничен по частоте в памяти (`emotes.ts`).

### Админка

CRUD-контроллеры (слова, категории, языки, цвета команд, статусы комнат, типы пользователей и др.) редактируют справочники, с которыми работает админ-панель web.

## Алиасы путей

`@modules`, `@services`, `@controllers`, `@entities`, `@middleware`, `@dto/*`, `@utils/*` (см. `tsconfig.json`). Jest резолвит их через `moduleNameMapper` в `package.json`.
