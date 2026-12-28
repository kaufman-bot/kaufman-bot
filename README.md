# KaufmanBot

**Fullstack-проект с AI с нуля до продакшена: NestJS + Angular + Prisma + PostgreSQL.**

![NestJS](https://img.shields.io/badge/NestJS-12-e0234e)
![Angular](https://img.shields.io/badge/Angular-19-DD0031)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6)

**KaufmanBot** — учебно-демонстрационный fullstack-проект и публичный дневник
разработки. С одной стороны это рабочая платформа для управления ботами:
аккаунты и API-ключи, роли, админ-панель и мониторинг; веб-чат с ботом, реакции
которого собраны из плагинов; операторская консоль переписки; двусторонний мост
в настоящий Telegram и прикладной домен заказа междугороднего такси. С другой —
полигон, на котором шаг за шагом показывается полный цикл создания
production-приложения с AI-ассистентом в Qoder IDE: от пустого репозитория до
CI/CD, e2e-тестов и продакшена.

- 🎬 **Видео-серия** — [7 частей](#-видео-серия-fullstack-проект-с-ai) на YouTube, Rutube и VK Видео
- 💻 **Код** — [github.com/kaufman-bot/kaufman-bot](https://github.com/kaufman-bot/kaufman-bot)
- 📝 **Серия на сайте автора** — [site15.ru/#videos](https://site15.ru/#videos)
- 👤 **Автор** — Ильшат Хамитов, [site15.ru](https://site15.ru)

## 📚 Оглавление

- [О проекте](#-о-проекте)
- [Видео-серия «Fullstack-проект с AI»](#-видео-серия-fullstack-проект-с-ai)
- [Возможности](#-возможности)
- [Технологии](#-технологии)
- [Архитектура](#-архитектура)
- [Структура проекта](#-структура-проекта)
- [📖 Документация проекта](#-документация-проекта)
- [Быстрый старт](#-быстрый-старт)
- [Запуск и остановка](#-запуск-и-остановка)
- [API](#-api)
- [База данных](#-база-данных)
- [VS Code расширения](#-vs-code-расширения)
- [MCP-серверы](#-mcp-model-context-protocol-серверы)
- [NPM-скрипты](#-npm-скрипты)
- [Тестирование](#-тестирование)
- [CI/CD на GitHub Actions](#-cicd-на-github-actions)
- [Форматирование и линтинг](#-форматирование-и-линтинг)
- [Безопасность](#-безопасность)
- [Решение проблем](#-решение-проблем)
- [Участие в проекте](#-участие-в-проекте)
- [Лицензия](#-лицензия)
- [Автор](#-автор)

## 🎯 О проекте

**KaufmanBot** — платформа для управления ботами с API-ключами. Пользователь
регистрируется, получает первый ключ и дальше управляет ими: выпускает новые,
переименовывает, продлевает, отключает и отзывает. Администратор видит все
аккаунты вместе с ключами, может менять роли и деактивировать пользователей.
Дашборд показывает состояние системы в реальном времени: health-check с метриками
БД, памяти и CPU и SSE-поток времени сервера.

Поверх этого живёт **бот**. Пользователь пишет ему в веб-чате (`/chat`), а реакции
собраны в плагинах: `ping`/`pong`, серверное время в таймзоне пользователя, экран
настроек с выбором языка и визард заказа такси. Оператор ведёт переписку в консоли
(`/mock-bot`): видит все диалоги, отвечает от имени бота, прикладывает
inline-клавиатуру из сохранённых пресетов и цитирует вопрос пользователя. Каждая
реплика фиксирует канал — веб-чат и/или Telegram, куда двусторонний мост (grammY +
webhook) переносит переписку целиком: от привязки чата по deep-link до правки уже
отправленного сообщения через `editMessageText`.

Отдельный слой — **прикладной домен такси**: справочники городов, услуг, слотов
выезда и количества пассажиров, водители с машинами, матрица цен с авторасчётом по
километражу, заказ-визард в чате с автоподбором свободной машины и админ-раздел
`/taxi` со списком заказов.

Проект задуман как **учебный полигон и референс полного цикла**: на нём
отрабатываются подходы, которые обычно остаются за кадром — AI-assisted
development, типизированный контракт API, два разных окружения и CI/CD с
e2e-прогоном живого стека. Часть решений здесь намеренно «показательная»:
важнее продемонстрировать инструмент и объяснить выбор, чем сократить код.

Что отрабатывается на проекте:

- **AI-assisted development** — работа с LLM в Qoder IDE, проектные MCP-серверы и skills для агента;
- **контракт API** — DTO со Swagger-декораторами → `swagger.json` → SDK → e2e-тесты;
- **плагинная архитектура** — бот-плагины за одним DI-токеном (`BOT_PLUGINS`, порядок = приоритет) и транзакционный outbox с восстановлением после рестарта;
- **внешний провайдер** — Telegram-мост с секретом вебхука, deep-link-привязкой чата, гейтом транспорта и снимками канала доставки;
- **сквозной прикладной домен** — таксопарк: справочники, цены, статусы заказов, подбор машины и админ-UI;
- **два окружения** — dev с Angular dev-server и прокси, prod с фронтендом внутри бэкенда;
- **CI/CD** — GitHub Actions с отчётами о тестах и ручным прогоном e2e на прод-сборке;
- **инфраструктура** — Docker Compose, Prisma-миграции, PM2 и S3-совместимое хранилище MinIO.

Статус: проект в активной разработке и развивается публично — новые части серии
добавляют функциональность и новые инженерные практики.

## 🎬 Видео-серия «Fullstack-проект с AI»

Публичный дневник разработки KaufmanBot: в каждой части проект прирастает новой
production-функциональностью, а вместе с ней разбирается очередной слой
инструментов — от миграций и Swagger до плагинной архитектуры бота и внешнего
мессенджера. Записи выходят на трёх площадках, а развёрнутые описания с таймкодами
— на сайте автора.

| Часть                          | О чём                                                                                                                                                                                                                                                                                                | Смотреть                                                                                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Создание проекта**        | NestJS + Angular без монорепо, Docker Compose и PostgreSQL, Prisma-миграции, health-check, SSE, версионирование API, туннель и PM2                                                                                                                                                                   | [YouTube](https://youtu.be/1MSIm8Te-QY) · [Rutube](https://rutube.ru/video/5f0217394026e166e7a224fc12f5c748/) · [VK Видео](https://vkvideo.ru/video-241775994_456239017) · [таймкоды](https://site15.ru/videos/part-1.html) |
| **2. Тестирование с AI**       | Unit, интеграционные и e2e-тесты, Swagger/OpenAPI, генерация SDK через HeyAPI, постепенная генерация кода LLM                                                                                                                                                                                        | [YouTube](https://youtu.be/6pSWtGoyS6I) · [Rutube](https://rutube.ru/video/c70facc53f796801d96b6850f360a618/) · [VK Видео](https://vkvideo.ru/video-241775994_456239022) · [таймкоды](https://site15.ru/videos/part-2.html) |
| **3. CI/CD с AI**              | GitHub Actions для бэкенда и фронтенда, линты и сборки, JUnit-отчёты, MCP для GitHub, скилл онбординга коммитов                                                                                                                                                                                      | [YouTube](https://youtu.be/-VUl5p5xe3I) · [Rutube](https://rutube.ru/video/8af7bfb3b9e759ca6732dbc8011293d9/) · [VK Видео](https://vkvideo.ru/video-241775994_456239023) · [таймкоды](https://site15.ru/videos/part-3.html) |
| **4. Прод с AI**               | `start:prod`, логи PM2, фронтенд внутри бэкенда через ServeStatic, e2e-workflow с выбором веток бэкенда и фронтенда                                                                                                                                                                                  | [YouTube](https://youtu.be/ceL0qmeQe84) · [Rutube](https://rutube.ru/video/70858b2775dffb17c2e9c203937788ea/) · [VK Видео](https://vkvideo.ru/video-241775994_456239038) · [таймкоды](https://site15.ru/videos/part-4.html) |
| **5. OpenSpec и плагины бота** | Веб-чат `/chat` и консоль оператора `/mock-bot` с ботом-заглушкой вместо живого мессенджера, контракт `BotPlugin` (`ping`/`time`), outbox `BotPluginTask` с recovery после рестарта, `PATCH /auth/me` с IANA-timezone, работа через OpenSpec (propose → apply → archive)                             | [YouTube](https://youtu.be/QgVRC0aSoSs) · [Rutube](https://rutube.ru/video/0e5e5a2f09a513b08084d8ed40bb777d/) · [VK Видео](https://vkvideo.ru/video-241775994_456239049) · [таймкоды](https://site15.ru/videos/part-5.html) |
| **6. Реальный Telegram**       | Inline-клавиатуры и пресеты кнопок, плагин настроек с выбором языка, мост к настоящему Telegram на grammy: реестр ботов, webhook с секретом, deep-link-привязка чата, гейт транспорта; админ-консоль «Телеграм боты», сессия переживает F5, расширение skills для агента                             | [YouTube](https://youtu.be/1u112LZZofI) · [Rutube](https://rutube.ru/video/9828455d2dea2f9ae225cb5626b9288b/) · [VK Видео](https://vkvideo.ru/video-241775994_456239063) · [таймкоды](https://site15.ru/videos/part-6.html) |
| **7. Плагин такси**            | Снимок канала доставки в каждой реплике (`channel`/`botName`/`operatorEmail`), ответ оператора с цитатой вопроса, правка последнего сообщения вместо нового (`editLast`), прикладной домен такси: справочники, матрица цен с авторасчётом, визард заказа с автоподбором машины, админ-раздел `/taxi` | [YouTube](https://youtu.be/3-Dz7GOlKxU) · [Rutube](https://rutube.ru/video/91521f97ffc6aa8e291923bf5d64c1dd/) · [VK Видео](https://vkvideo.ru/video-241775994_456239084) · [таймкоды](https://site15.ru/videos/part-7.html) |

Отдельная линия серии — **как работать с кодом, который пишет AI**: постановка
задачи, проверка сгенерированного, движение от простого к сложному и разбор
изменений на небольшие логичные коммиты.

## ✨ Возможности

| Блок                    | Что уже работает                                                                                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Аутентификация**      | Регистрация USER-аккаунта, вход по API-ключу, профиль (`/auth/me`) и его правка (`PATCH /auth/me`), пароли — `scrypt` из `node:crypto`                                                                                 |
| **Вход через Telegram** | Кнопка «Войти с помощью Telegram» в навбаре и на `/login`: активный бот типа `AUTH` или `MIXED` подтверждает одноразовый хэш командой `/start <хэш>`, пользователь `USER` создаётся или переиспользуется автоматически |
| **API-ключи**           | Выпуск (секрет показывается один раз), переименование, включение/отключение, продление, отзыв; чужие ключи недоступны                                                                                                  |
| **Роли**                | `USER`, `ADMIN`, `GUEST`; админ-эндпоинты закрыты `AdminGuard`                                                                                                                                                         |
| **Админ-панель**        | Список аккаунтов с ключами, деактивация, смена роли, удаление аккаунта с каскадом ключей, назначение пользователю цели-бота                                                                                            |
| **Мониторинг**          | Health-check: статус и задержка БД, память, CPU, счётчики пользователей и ключей                                                                                                                                       |
| **Реальное время**      | SSE-поток времени сервера и обновление дашборда без перезагрузки                                                                                                                                                       |
| **Веб-чат**             | Диалог с ботом (`/chat`): история, отправка, SSE-поток; нажатие inline-кнопки пишется в историю, но не эхом возвращается пользователю                                                                                  |
| **Плагины бота**        | `ping`/`pong`, серверное время в таймзоне пользователя, экран настроек с выбором языка, визард заказа такси; отказ плагина — ответ, а не тишина                                                                        |
| **Надёжность ответа**   | Outbox-строка `BotPluginTask` в той же транзакции, что и сообщение; sweep возвращает незакрытые задачи после рестарта                                                                                                  |
| **Консоль оператора**   | `/mock-bot`: все диалоги со счётчиками непрочитанного, ответ от имени бота, кнопки из пресетов, ответ с цитатой, SSE-поток всех событий                                                                                |
| **Кнопки и пресеты**    | Inline-клавиатуры в репликах (лимиты 12/64/256), owner-scope CRUD пресетов; кнопки сообщения — снимок, правка пресета не переписывает прошлые ответы                                                                   |
| **Telegram-мост**       | Реестр ботов с маскированным токеном, webhook с секретом, привязка чата по deep-link, доставка ответов в обе стороны, правка через `editMessageText`                                                                   |
| **Такси**               | Справочники (города с километражом, услуги с наценками, слоты, пассажиры, водители и машины), матрица цен с авторасчётом, заказы с автоподбором машины                                                                 |
| **Профиль**             | `timezone` (IANA, синхронизируется с браузера) и `language` (`en`/`ru`) на аккаунте                                                                                                                                    |
| **Сессия**              | API-ключ хранится в `localStorage`, F5 возвращает в сессию без повторного ввода                                                                                                                                        |
| **Контракт API**        | Swagger UI на `/swagger`, `swagger.json` при старте, SDK из OpenAPI для e2e                                                                                                                                            |
| **Инфраструктура**      | PostgreSQL + MinIO в Docker Compose, Prisma-миграции, PM2, раздача фронтенда бэкендом в prod                                                                                                                           |
| **CI/CD**               | GitHub Actions: линт, сборка и unit-тесты; ручной e2e-прогон прод-стека с отчётами                                                                                                                                     |
| **AI-инструменты**      | Проектные MCP-серверы, skills для агента, OpenSpec-спецификации, генерация тестов и кода                                                                                                                               |

## 🧱 Технологии

| Слой               | Стек                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| **Backend**        | NestJS 12, TypeScript 6, Prisma 7 (ESM), PostgreSQL 18 + pgvector, Swagger/OpenAPI, grammy          |
| **Frontend**       | Angular 19 (standalone + signals), RxJS, SSR-сборка с prerender и hydration, Jest, Playwright       |
| **Инфраструктура** | Docker Compose (PostgreSQL, MinIO), PM2, GitHub Actions, tuna.am                                    |
| **AI-разработка**  | Qoder IDE, MCP (postgres, github, minio-storage, playwright, context7, sequential-thinking), skills |
| **Качество**       | Vitest + JUnit (backend), Jest + Playwright (frontend), Oxlint, angular-eslint, Prettier, Husky     |

## 🏗 Архитектура

```text
Angular SPA ─────HTTP─────▶ /api/v1 (NestJS) ──Prisma──▶ PostgreSQL 18 (pgvector)
   ▲         │
   │         ├── BOT_PLUGINS: ping · time · settings · taxi → outbox BotPluginTask
   │         └── ChatEventsService (RxJS) ──▶ Telegram-мост (grammY) ⇄ Telegram Bot API
   └── SSE: /time/stream · /chat/stream · /mock-bot/stream
```

- **Backend** — NestJS: ровно один `AppModule`, URI-версионирование `/api/v1`, Swagger, guards (`x-api-key`, роль `ADMIN`), сервисы и Prisma; при старте пишет `backend/swagger.json`.
- **Бот** — `ChatService` принимает сообщение (текст или нажатие кнопки) и в той же транзакции заводит outbox-задачу; `BotPluginsService` отдаёт её первому подходящему плагину и пишет ответ `BOT`; после рестарта sweep доводит незакрытые задачи. Ответ визарда может прийти правкой последнего пузыря (`editLast`), а не новым сообщением.
- **Каналы доставки** — `MessageChannelService` одним резолвером решает, куда уходит реплика (только веб или веб + Telegram), и тем же решением пишется снимок `channel`/`botName` в строку сообщения — история и фактическая доставка не расходятся.
- **Frontend** — Angular: дашборд, `/chat`, `/mock-bot`, `/telegram-bots` и раздел `/taxi`; в dev ходит в API через прокси `/api` (`frontend/proxy.conf.json`).
- **Dev** — backend `:3000`, `ng serve` `:4200` и HTTPS-туннель tuna.am, который в dev поднимает сам backend при пустом `TELEGRAM_WEBHOOK_BASE_URL`; поднятый адрес печатается и в логи backend (`Public base URL: …`), и в консоль `npm run start:dev` (строка `Tunnel: …`).
- **Prod** — бэкенд раздаёт собранный фронтенд через `ServeStaticModule`: приложение, API и Swagger живут на одном порту `:3000`.
- **Контракт** — DTO со Swagger-декораторами → `swagger.json` → типизированный SDK (`@hey-api/openapi-ts`) → e2e-тесты.

## 📦 Структура проекта

```
kaufman-bot/
├── .mcp.json               # Проектные MCP-серверы (Qoder, Claude Code, Cursor)
├── .qoder/                 # Конфигурация Qoder IDE
│   ├── commands/opsx/      #   slash-команды OpenSpec (propose/apply/update/sync/archive/explore)
│   ├── skills/             #   их skill-описания
│   └── mcp.json            #   MCP-серверы для Qoder
├── .gitmodules             # Маппинг gitlink'а opwork/ на URL (без него любые
│                           # `git submodule …` падают с exit 128)
├── .agents/skills/         # Skills для AI-агента: контракт API, миграции, коммиты, стиль бэкенда, README
├── .github/workflows/
│   ├── ci.yml              # Линт + сборка + unit-тесты backend/frontend на push в main
│   └── e2e-prod.yml        # Ручной прогон: start:prod + e2e фронта и бэка + stop:prod
├── scripts/
│   ├── github-mcp-server.sh  # Обёртка запуска GitHub MCP-сервера в Docker
│   ├── docker-health.sh      # Ожидание healthcheck контейнеров (сажает start-скрипты)
│   └── dev-tunnel-access.sh  # Адрес dev-туннеля tuna в консоли `npm run start:dev`
├── docs/                   # Проектная память в репозитории: архитектура, окружение,
│   ├── README.md           #   тестирование, pitfalls, решения — карта см. ниже
│   ├── architecture.md
│   ├── environment.md
│   ├── testing.md
│   ├── pitfalls.md
│   └── decisions.md
├── openspec/               # Спецификации и изменения (proposal / design / tasks / delta)
│   ├── specs/              #   выпущенные возможности
│   └── changes/            #   активные изменения + archive/ для закрытых
├── .vscode/                # VS Code конфигурация
│   ├── extensions.json     # Рекомендуемые расширения
│   ├── settings.json       # Настройки редактора + MCP-серверы (для VS Code)
│   ├── launch.json         # Конфигурации отладки
│   └── tasks.json          # Задачи сборки/тестирования
├── backend/              # NestJS backend
│   ├── client/           # Собранный frontend для prod (ng build, в .gitignore)
│   ├── prisma/
│   │   ├── schema.prisma # Схема базы данных
│   │   └── migrations/   # Prisma-миграции
│   ├── src/
│   │   ├── constants/    # Общие константы по доменам (auth, api-key, buttons,
│   │   │                 #   button-presets, chat, taxi, telegram-bot)
│   │   ├── crud/         # CRUD-зона: controllers/, dto/, services/ (users, api-keys,
│   │   │                 #   button-presets, telegram-bots, справочники такси …)
│   │   ├── domain/       # Доменная зона: controllers/ (use-case-маршруты), dto/,
│   │   │                 #   interfaces/ (общие типы домена), services/ (auth, chat,
│   │   │                 #   mock-bot, telegram-*, taxi-orders/pricing …) и plugins/ —
│   │   │                 #   папка на плагин (ping-pong, time, settings, taxi);
│   │   │                 #   диспетчер bot-plugins.service.ts и контракт — в корне
│   │   ├── errors/       # Доменные ошибки: AppError + подклассы (400/401/403/404/409),
│   │   │                 #   error-codes/error-messages, parseOrThrow, HttpExceptionFilter
│   │   ├── schemas/      # Zod-схемы (валидация входа + DTO-мапперы), одна схема — файл
│   │   ├── guards/       # ApiKeyGuard (x-api-key) и AdminGuard (роль ADMIN)
│   │   ├── interfaces/   # Кросс-зонные типы: bot-webhook-port, sse-message-event, telegram-sender
│   │   ├── utils/        # Хелперы (хеширование, генерация ключей, язык)
│   │   ├── prisma/       # PrismaService и PrismaModule
│   │   ├── seed/         # Seed-сервисы (админ, демо-пользователи, справочники такси)
│   │   ├── generated/    # Сгенерированный Prisma Client (в .gitignore)
│   │   ├── app.module.ts # Единственный Nest-модуль: контроллеры, провайдеры, BOT_PLUGINS, APP_FILTER
│   │   └── main.ts       # Точка входа (Swagger + swagger.json)
│   ├── test/
│   │   ├── generated/    # OpenAPI SDK для e2e-тестов (npm run generate:openapi-ts)
│   │   ├── utils/        # ActivityHelper, HTTP-фикстуры, проверка доступности backend
│   │   └── *.e2e-spec.ts # E2E-тесты (бьют в уже запущенный backend)
│   ├── openapi-ts.config.ts  # Генерация SDK из swagger.json
│   ├── vitest.config.ts / vitest.config.e2e.ts  # юниты и e2e раздельно
│   └── package.json
├── frontend/             # Angular frontend
│   ├── src/
│   │   ├── app/
│   │   │   ├── app.routes.ts             # /login, /chat, /mock-bot, /telegram-bots, /taxi/*
│   │   │   ├── session.service.ts        # сессия на signal + localStorage, переживает F5
│   │   │   ├── crud/                     # CRUD-зона: справочники такси + layout, telegram-bots-admin, sdk-client/sdk-error
│   │   │   ├── domain/                   # доменная зона: chat, mock-bot, dashboard, login, taxi orders/prices + их сервисы
│   │   │   └── utils/                   # бейджи идентичности, разбор ошибок API
│   │   └── proxy.conf.json  # Прокси /api на backend
│   ├── e2e/                # Playwright-спеки (e2e против живого прод-стека)
│   ├── playwright.config.ts # Конфиг Playwright + JUnit-отчёт в test-results/
│   ├── jest.config.js      # Конфиг Jest + jest-junit отчёт
│   └── package.json
├── docker-compose.yml    # PostgreSQL + MinIO
├── ecosystem.config.cjs  # PM2 config для dev
├── ecosystem-prod.config.cjs  # PM2 config для prod
├── start-dev.sh          # Скрипт запуска dev
├── stop-dev.sh           # Скрипт остановки dev
├── start-prod.sh         # Скрипт запуска prod
├── stop-prod.sh          # Скрипт остановки prod
├── opwork/               # Справочный проект: gitlink на site15/opwork, в .gitignore;
│                         # инициализируется только по запросу (`git submodule update
│                         # --init opwork`), CI его не трогает
├── kaufman-bot.code-workspace  # VS Code workspace (backend + frontend)
└── package.json          # Корневые скрипты
```

---

## 📖 Документация проекта

Вся проектная память живёт в репозитории — правила, архитектура, окружение,
баги и подводные камни, решения и долг. Личная память разработчика или
AI-агента **не** является источником истины: клон + `README` + `docs/` +
`.agents/skills/` достаточны, чтобы продолжить работу с любой машины.

| Где что искать                                                                                                           | Файл                                                                 |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Топология Nest-модуля, URL/версионирование, плагинная система и outbox, ServeStatic в prod                               | [`docs/architecture.md`](docs/architecture.md)                       |
| Порты, Docker, PM2, `.env`, Prisma CLI, уровни MCP, `opwork`-сабмодуль                                                   | [`docs/environment.md`](docs/environment.md)                         |
| Наборы тестов, OpenAPI SDK workflow, Playwright, конвенции fixture-hygiene                                               | [`docs/testing.md`](docs/testing.md)                                 |
| Воспроизведённые баги с root cause (Nest multi-provider, supertest ESM, GitHub Actions gitlink, PM2 npm-wrapper, …)      | [`docs/pitfalls.md`](docs/pitfalls.md)                               |
| Настройка OpenSpec-автоматизации в GitHub Actions (issues → Qoder-агент → PR → автоархив)                                | [`docs/openspec-github-actions.md`](docs/openspec-github-actions.md) |
| ADR-lite: «почему выбрано именно это», alternatives, expiry conditions                                                   | [`docs/decisions.md`](docs/decisions.md)                             |
| Детали чата, плагинов бота, inline-кнопок, Telegram-моста и домена такси (эндпоинты, снимки, валидации)                  | [`backend/README.md`](backend/README.md)                             |
| UI чата и консоли: бейджи каналов доставки, цитаты, цвета идентичности, экраны админки такси                             | [`frontend/README.md`](frontend/README.md)                           |
| Отложенный долг с якорями в коде                                                                                         | [`BACKLOG.md`](BACKLOG.md)                                           |
| Жёсткие правила для агента и контрибьюторов (migrations-only, DTO/Swagger, e2e hygiene, topology, service split, memory) | [`.agents/skills/`](.agents/skills)                                  |
| OpenSpec-контекст, видимый воркфлоу                                                                                      | [`openspec/config.yaml`](openspec/config.yaml)                       |
| Поведенческие спецификации выпущенных возможностей                                                                       | [`openspec/specs/`](openspec/specs)                                  |
| Активные и архивные изменения (proposal / design / tasks / delta)                                                        | [`openspec/changes/`](openspec/changes)                              |

Правило переноса и карта «kind → location»:
[`.agents/skills/agent-memory-policy/SKILL.md`](.agents/skills/agent-memory-policy/SKILL.md).

---

## 🚀 Быстрый старт

### Требования

- Node.js 24+ (см. `.nvmrc`)
- Docker и Docker Compose
- npm
- VS Code (рекомендуется); для AI-workflow подойдёт любая IDE с поддержкой MCP,
  включая Qoder IDE, в которой записана серия

### 1. Клонирование и установка

```bash
git clone git@github.com:kaufman-bot/kaufman-bot.git
cd kaufman-bot
npm run install:all

# Prisma читает DATABASE_URL из backend/.env даже при генерации клиента
cp backend/.env.example backend/.env

# Prisma Client создаётся локально и нужен для сборки backend
cd backend && npm run generate:prisma && cd ..
```

SDK для e2e-тестов генерируется из `swagger.json`, который backend пишет при
старте: после первого `npm run start:dev` выполните
`cd backend && npm run generate:openapi-ts`.

### 2. Открыть в VS Code

```bash
code kaufman-bot.code-workspace
```

VS Code автоматически:

- предложит установить рекомендуемые расширения (нажми **Install All**)
- подхватит настройки редактора, форматтера, MCP-серверов
- загрузит конфигурации отладки и задач

### 3. Запуск dev-окружения

```bash
npm run start:dev
```

Скрипт выполнит:

1. Создание `backend/.env` из `.env.example` (если отсутствует)
2. Запуск PostgreSQL и MinIO в Docker
3. Ожидание healthcheck обоих сервисов
4. Применение Prisma-миграций
5. Запуск backend (порт 3000) и frontend (порт 4200) через PM2; dev-туннель управляется backend-ом (tuna.am, `DEV_TUNNEL_PORT`).
6. Ожидание адреса dev-туннеля и печать `Tunnel: https://…` в этой же консоли
   (`scripts/dev-tunnel-access.sh` читает `tuna tunnel list --json`).

### 4. Проверка MCP

После запуска инфраструктуры MCP-серверы автоматически подключаются к локальным сервисам:

| MCP-сервер            | Подключение                  | Статус                                |
| --------------------- | ---------------------------- | ------------------------------------- |
| `postgres`            | `localhost:5432/kaufman_bot` | ✅ готов после `docker compose up -d` |
| `minio-storage`       | `localhost:29000`            | ✅ готов после `docker compose up -d` |
| `github`              | GitHub API через Docker      | ✅ готов после `gh auth login`        |
| `context7`            | интернет                     | ✅ всегда доступен                    |
| `sequential-thinking` | —                            | ✅ всегда доступен                    |
| `playwright`          | —                            | ✅ всегда доступен                    |

### Переменные окружения

Файл `backend/.env` создаётся автоматически из `backend/.env.example` при первом запуске. Содержимое:

```env
DATABASE_URL="postgresql://kaufman:kaufman@localhost:5432/kaufman_bot?schema=public"
PORT=3000

# Default admin credentials
ADMIN_EMAIL=admin@kaufman.bot
ADMIN_PASSWORD=change-me
ADMIN_API_KEY=change-me

# Default USER #1 / USER #2 credentials (демо-аккаунты для чата и консоли)
USER1_EMAIL=user1@kaufman.bot
USER1_PASSWORD=change-me
USER1_API_KEY=change-me
USER2_EMAIL=user2@kaufman.bot
USER2_PASSWORD=change-me
USER2_API_KEY=change-me

# MinIO / S3-compatible object storage
MINIO_ENDPOINT=localhost
MINIO_PORT=29000
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin123
MINIO_USE_SSL=false

# Telegram integration (real Bot API via grammy)
# Режим получения обновлений: webhook (по умолчанию) или polling.
# polling тянет обновления через getUpdates и использует TELEGRAM_PROXY_URL,
# поэтому работает, даже когда входящие соединения от Telegram заблокированы.
TELEGRAM_RECEIVE_MODE=webhook

# Публичный HTTPS-origin, куда Telegram доставляет вебхуки (режим webhook):
# ${TELEGRAM_WEBHOOK_BASE_URL}/api/telegram/webhook/<botId>.
# В dev оставлять пустым: backend сам поднимает tuna-туннель и сам печатает
# его адрес в логи. Непустое значение перебивает dev-туннель и протухает при
# каждом рестарте (tuna выдаёт новый хост).
TELEGRAM_WEBHOOK_BASE_URL=

# URL прокси для всех запросов к Telegram Bot API (вебхуки, long polling и
# исходящие сообщения): http(s):// или socks4/socks5://, креды можно в URL
# (http://user:pass@host:port). Пусто — прямое подключение.
TELEGRAM_PROXY_URL=

# Порт, куда форвардит dev-туннель (`tuna http ${DEV_TUNNEL_PORT}`), только dev.
DEV_TUNNEL_PORT=4200
```

`SeedService` при старте читает `ADMIN_*` и `USER{1,2}_*` (upsert по email/ключу,
пароль хэшируется `scrypt`; при неполном наборе переменных пользователь
пропускается с предупреждением) и заполняет справочники такси, **только пока они
пусты** — правки администратора перезапись не теряют. `E2E_BASE_URL`
(не входит в шаблон) переопределяет адрес бэкенда для e2e-тестов.

Полный inventory переменных и их consumers —
[`docs/environment.md`](docs/environment.md).

---

## 🛠 Запуск и остановка

### Dev-режим (разработка)

**Запуск:**

```bash
npm run start:dev
# или
./start-dev.sh
```

Скрипт выполнит:

1. Создание `backend/.env` из `.env.example` (если отсутствует)
2. Запуск PostgreSQL (образ `pgvector/pgvector:pg18`) и MinIO через `docker compose up -d`
3. Ожидание healthcheck обоих сервисов
4. Применение Prisma-миграций
5. Запуск backend (порт 3000) и frontend (порт 4200) через PM2; dev-туннель управляется backend-ом (tuna.am, `DEV_TUNNEL_PORT`).
6. Ожидание адреса dev-туннеля (до `DEV_TUNNEL_WAIT_TRIES` секунд) и его печать в
   консоли запуска — строка `Tunnel: https://…`.

**Остановка:**

```bash
npm run stop:dev
# или
./stop-dev.sh
```

Останавливает все PM2-процессы и Docker-контейнеры.

**Доступ:**

- Frontend: http://localhost:4200 — страницы `/` (дашборд), `/login`, `/chat`,
  `/mock-bot`, `/telegram-bots` и `/taxi` (админка такси)
- Backend API: http://localhost:3000/api/v1
- Swagger UI: http://localhost:3000/swagger
- Туннель: адрес печатается прямо в консоли `npm run start:dev` — после старта
  окружения скрипт ждёт появления активного туннеля в `tuna tunnel list --json`
  (`scripts/dev-tunnel-access.sh`) и выводит
  `Tunnel: https://…` с портом форварда и путём вебхука
  `/api/telegram/webhook/<botId>`. Тот же блок пишет backend в свои логи —
  `npx pm2 logs kaufman-bot-backend` содержит строки `Dev tunnel started at …`,
  `Public base URL: …`, `Dev tunnel forwards: … -> http://127.0.0.1:4200` и
  `Telegram webhook URL: …/api/telegram/webhook/<botId>`; dev-сервер разрешает
  хосты `*.ru.tuna.am` и `*.2na.am`. Хост выдаётся новый на каждый старт, поэтому
  адрес берут только из вывода запуска или из логов: адрес прошлого процесса tuna —
  это мёртвый сайт, и консольный вывод исключает его по снимку туннелей, снятому
  до `pm2 start`.

**Реальный Telegram в dev.** По умолчанию используется `TELEGRAM_RECEIVE_MODE=webhook`:
`TELEGRAM_WEBHOOK_BASE_URL` оставлять **пустым** — backend сам поднимает
туннель tuna, логирует его адрес и best-effort регистрирует `setWebhook` для всех
активных ботов (токен берётся из реестра, секрет вебхука генерируется на этапе
создания бота). Если входящие соединения от Telegram недоступны, задайте
`TELEGRAM_RECEIVE_MODE=polling` — backend будет забирать обновления через
`getUpdates` (и `TELEGRAM_PROXY_URL`, если он указан), а вебхук-эндпоинт останется
рабочим для режима `webhook`. Ручная запись адреса в
`TELEGRAM_WEBHOOK_BASE_URL` — это fallback для случая, когда автоматический
туннель недоступен; такой base перебивает dev-туннель и требует обновления после
каждого рестарта (протухший хост регистрирует вебхук в никуда — молчат оба
направления моста). Дальше: завести бота в `/telegram-bots`,
назначить его пользователю как цель (`PUT /admin/users/:id/telegram-target`),
нажать «Запустить» и выполнить `/start` в Telegram — только после этого
появляется привязка `telegramChatId`, и ответы бота уходят в чат Telegram.

### Prod-режим (продакшен)

**Запуск:**

```bash
npm run start:prod
# или
./start-prod.sh
```

Скрипт выполнит:

1. Создание `backend/.env` из `.env.example` (если отсутствует)
2. Сборку frontend (`npm run build`)
3. Сборку backend (`npm run build`)
4. Запуск PostgreSQL и MinIO в Docker
5. Ожидание healthcheck базы данных
6. Применение Prisma-миграций
7. Запуск backend в cluster mode через PM2 (с ограничением памяти 1GB)

После запуска backend сам раздаёт собранный фронтенд как статику
(`@nestjs/serve-static`, путь `backend/client/browser`): фронтенд,
API и Swagger UI работают на одном порту 3000. Отдельный сервер для фронта в
prod не нужен; Angular SSR-сервер не запускается — страницы отдаются
пререндеренными и гидрируются на клиенте.

`ecosystem-prod.config.cjs` держит `exec_mode: 'cluster'` с **`instances: 1`**:
шина чата (`ChatEventsService`) живёт в памяти процесса, поэтому при нескольких
воркерах каждый отправил бы исходящий ответ в Telegram повторно. Горизонтальное
масштабирование станет возможным после переноса шины на Redis/BullMQ
(см. [`BACKLOG.md`](BACKLOG.md) #1–#2).

В dev-режиме (`npm run start:dev`) `ServeStaticModule` не подключается —
фронтенд живёт на отдельном dev-сервере Angular (порт 4200) с прокси `/api`
на backend. Статика раздаётся только при `NODE_ENV=production`.

**Доступ (prod):**

- Frontend: http://localhost:3000 (статика из `backend/client/browser`)
- Backend API: http://localhost:3000/api/v1
- Swagger UI: http://localhost:3000/swagger

**Остановка:**

```bash
npm run stop:prod
# или
./stop-prod.sh
```

---

## 🔧 API

Backend использует URI-версионирование. Все эндпоинты начинаются с `/api/v1/`.

### Аккаунт, ключи, админ

| Метод  | Путь                                       | Описание                                                                                                       |
| ------ | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/v1/auth/register`                    | Регистрация USER-аккаунта, выдаёт первый API-ключ (секрет один раз)                                            |
| POST   | `/api/v1/auth/login`                       | Вход по API-ключу; возвращает профиль (язык, таймзона, цель-бот)                                               |
| GET    | `/api/v1/auth/me`                          | Профиль пользователя за предъявленным API-ключом                                                               |
| PATCH  | `/api/v1/auth/me`                          | Правка профиля: `timezone` (IANA или `null`), `language` (`en`/`ru`)                                           |
| GET    | `/api/v1/auth/telegram`                    | Публичная доступность входа через Telegram: `{ enabled, botName, botUsername }`                                |
| POST   | `/api/v1/auth/telegram/sessions`           | Создать браузерную сессию входа: одноразовый хэш, deep-link `t.me/<bot>?start=<хэш>`, TTL 10 минут (публичный) |
| GET    | `/api/v1/auth/telegram/sessions/{hash}`    | Статус сессии: `PENDING`, `CONFIRMED` (одноразово с `apiKey`), `CONSUMED` или `EXPIRED` (публичный)            |
| GET    | `/api/v1/api-keys`                         | Список ключей текущего аккаунта (секреты замаскированы)                                                        |
| POST   | `/api/v1/api-keys`                         | Выпустить новый ключ для текущего аккаунта                                                                     |
| PATCH  | `/api/v1/api-keys/{id}`                    | Переименовать / включить-выключить / продлить ключ                                                             |
| DELETE | `/api/v1/api-keys/{id}`                    | Отозвать и удалить ключ                                                                                        |
| GET    | `/api/v1/admin/users`                      | Список всех аккаунтов с их ключами (ADMIN)                                                                     |
| GET    | `/api/v1/admin/users/{id}`                 | Один аккаунт (ADMIN)                                                                                           |
| PATCH  | `/api/v1/admin/users/{id}`                 | Деактивация/активация аккаунта, смена роли (ADMIN)                                                             |
| DELETE | `/api/v1/admin/users/{id}`                 | Удаление аккаунта, ключи каскадно (ADMIN)                                                                      |
| PUT    | `/api/v1/admin/users/{id}/telegram-target` | Назначить/сбросить пользователю цель транспорта (ADMIN)                                                        |

### Веб-чат и консоль оператора

| Метод          | Путь                                               | Описание                                                                        |
| -------------- | -------------------------------------------------- | ------------------------------------------------------------------------------- |
| GET            | `/api/v1/chat/messages`                            | История диалога текущего пользователя (нажатия кнопок `kind=BUTTON` скрыты)     |
| POST           | `/api/v1/chat/messages`                            | Отправить сообщение боту: `{ content }`                                         |
| POST           | `/api/v1/chat/button-callbacks`                    | Нажатие inline-кнопки: `{ callbackData }` (≤ 256), `201`; эха в ответ нет       |
| GET            | `/api/v1/chat/stream`                              | SSE своих событий (`?apiKey=`)                                                  |
| GET            | `/api/v1/mock-bot/conversations`                   | Все диалоги со счётчиками непрочитанного и каналом последнего сообщения (ADMIN) |
| GET            | `/api/v1/mock-bot/conversations/{userId}/messages` | Сообщения диалога, включая нажатия кнопок (ADMIN)                               |
| POST           | `/api/v1/mock-bot/conversations/{userId}/messages` | Ответ от имени бота: `{ content?, buttons?, replyToMessageId? }` (ADMIN)        |
| GET            | `/api/v1/mock-bot/stream`                          | SSE всех событий чата (ADMIN)                                                   |
| GET / POST     | `/api/v1/mock-bot/presets`                         | Список и создание пресетов inline-клавиатур (ADMIN, owner-scope)                |
| PATCH / DELETE | `/api/v1/mock-bot/presets/{id}`                    | Правка/удаление своего пресета; чужой id → `404` (ADMIN)                        |

### Telegram

| Метод                | Путь                            | Описание                                                                              |
| -------------------- | ------------------------------- | ------------------------------------------------------------------------------------- |
| GET / POST           | `/api/v1/telegram/bots`         | Список своих ботов (токены маскированы) и создание бота (ADMIN)                       |
| GET / PATCH / DELETE | `/api/v1/telegram/bots/{id}`    | Чтение, правка (`isActive`, токен, `settings`), удаление с unregister вебхука (ADMIN) |
| POST                 | `/api/v1/telegram/launch`       | Одноразовый deep-link `https://t.me/<bot>?start=<token>` для привязки чата            |
| POST                 | `/api/telegram/webhook/{botId}` | Приём обновлений от Telegram; без версии (`VERSION_NEUTRAL`), секрет в заголовке      |

### Вход через Telegram

Публичные эндпоинты `auth/telegram*` не требуют API-ключа и обслуживаются
активным ботом типа `AUTH` или `MIXED` (`pluginType=AUTH|MIXED`,
`isActive=true`, `isLoginActive=true`, заполненный `botUsername`); активным для
входа может быть только один бот. Бот типа `MIXED` одновременно обслуживает
обычный чат и вход через Telegram. Неавторизованный пользователь видит кнопку «Войти с помощью
Telegram» в навбаре рядом с «Вход» и на странице `/login`, только когда
`GET /api/v1/auth/telegram` вернул `enabled: true`.

Существующий авторизованный аккаунт может привязать Telegram-чат в разделе
«Профиль» кнопкой «Привязать Telegram»: она запрашивает одноразовый deep-link
`https://t.me/<botUsername>?start=<token>` у назначенного пользователю
Telegram-бота.

Клик «Войти с помощью Telegram» создаёт браузерную сессию входа, открывает deep-link
`https://t.me/<botUsername>?start=<хэш>` в новой вкладке и опрашивает статус
примерно раз в 2 секунды до истечения `expiresAt`. Бот подтверждает
`/start <хэш>`, находит или создаёт пользователя `USER` с синтетическим e-mail
и выпускает одноразовый API-ключ; браузер сохраняет ключ через обычный
`SessionService.login` и переходит на `/chat`. Сессия живёт 10 минут и
одноразова; при `EXPIRED`, `CONSUMED` или ошибке интерфейс показывает сообщение
и останавливает опрос. Ограничение частоты запросов публичных эндпоинтов —
открытый долг (см. [`docs/architecture.md`](docs/architecture.md)).

### Такси (ADMIN)

| Метод                       | Путь                                                | Описание                                                               |
| --------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------- |
| GET / POST                  | `/api/v1/taxi/cities`                               | Города маршрута с `distanceKm`; имя unique (`409`)                     |
| PATCH / DELETE              | `/api/v1/taxi/cities/{id}`                          | Правка/удаление города (город с подтверждёнными заказами не удаляется) |
| GET / POST / PATCH / DELETE | `/api/v1/taxi/services[/{id}]`                      | Доп. услуги с `surcharge` и флагом `isCarFeature`                      |
| GET / POST / PATCH / DELETE | `/api/v1/taxi/departure-slots[/{id}]`               | Слоты выезда `HH:MM`                                                   |
| GET / POST / PATCH / DELETE | `/api/v1/taxi/passenger-options[/{id}]`             | Варианты количества пассажиров                                         |
| GET / POST / PATCH / DELETE | `/api/v1/taxi/drivers[/{id}]`                       | Водители; удаление каскадно сносит машины                              |
| GET / POST / PATCH / DELETE | `/api/v1/taxi/drivers/{driverId}/cars[/{carId}]`    | Машины водителя: `plate`, `seats`, `features`                          |
| GET                         | `/api/v1/taxi/price-matrix`                         | Вся матрица цен с названиями городов                                   |
| PUT                         | `/api/v1/taxi/price-matrix/{fromCityId}/{toCityId}` | Upsert цены пары (строка нормализуется → пара симметрична)             |
| POST                        | `/api/v1/taxi/price-matrix/auto-calc`               | Авторасчёт всех пар от цены между крайними городами: `{ price }`       |
| GET                         | `/api/v1/taxi/orders?status=`                       | Заказы (по умолчанию `NEW` + `CONFIRMED`, `DRAFT` не отдаются)         |
| PATCH                       | `/api/v1/taxi/orders/{id}`                          | Смена статуса; `COMPLETED`/`CANCELLED` освобождают машину              |

### Служебные

| Метод | Путь                  | Описание                                                 |
| ----- | --------------------- | -------------------------------------------------------- |
| GET   | `/api/v1/time`        | Текущее время сервера (JSON)                             |
| GET   | `/api/v1/time/stream` | SSE-поток с обновлением времени каждую секунду           |
| GET   | `/api/v1/health`      | Проверка состояния системы (БД, память, CPU, статистика) |
| GET   | `/swagger`            | Swagger UI (без глобального префикса `/api`)             |

Эндпоинты времени и здоровья публичные; `auth/me`, `api-keys/*`, `chat/*`,
`mock-bot/*`, `telegram/*` защищены `ApiKeyGuard`, а `admin/users/*`,
`mock-bot/presets/*`, `telegram/bots/*` и весь `taxi/*` дополнительно
`AdminGuard` (роль `ADMIN`, иначе `403`). На защищённых эндпоинтах ключ
передаётся заголовком `x-api-key` или параметром `?apiKey=` (для клиентов вроде
`EventSource`, которые не могут задать заголовок); заголовок имеет приоритет. У
публичных `/time`, `/time/stream` и `/health` параметра `apiKey` в контракте нет
вовсе. Секрет ключа показывается только в ответе создания — в остальных чтениях
он маскируется (`sk-3f9c1…`); так же маскируется `botToken` Telegram-бота
(`first6…last4`), а `webhookSecret` не отдаётся никогда.

Отдельные семантические детали контракта:

- **Нажатие кнопки не эхоится** — `POST /chat/button-callbacks` пишет
  `Message(kind=BUTTON)`, но `GET /chat/messages` и `GET /chat/stream`
  пользователю его не отдают; видит нажатие только поток консоли `/mock-bot`.
- **Ответ плагина приходит по SSE, а не в HTTP-ответе** — нажатие всегда `201`;
  отказ плагина или подтверждение прилетают обычным `BOT`-сообщением.
- **Гейт транспорта** — если цель пользователя выключена (`bot.isActive = false`),
  `POST /chat/messages` и `POST /chat/button-callbacks` дают `409 Conflict`,
  ничего не записывая.
- **Правка вместо нового сообщения** — события с `edited: true` и `messageId`
  означают, что последний `BOT`-пузырь переписан (визард такси), а не добавлен.
- **Снимки доставки** — `channel`, `botName`, `operatorEmail`, `replyTo` и
  производный `deliveredTo` приходят на каждом сообщении чата.

### Примеры запросов

**Получить время сервера:**

```bash
curl http://localhost:3000/api/v1/time
```

**Проверить API-ключ:**

```bash
curl -H "x-api-key: $ADMIN_API_KEY" http://localhost:3000/api/v1/auth/me
```

**Зарегистрировать аккаунт (в ответе — первый API-ключ):**

```bash
curl -X POST http://localhost:3000/api/v1/auth/register \
  -H "content-type: application/json" \
  -d '{ "email": "user@example.com", "password": "super-secret-123" }'
```

**Выпустить и отозвать ключ:**

```bash
curl -X POST http://localhost:3000/api/v1/api-keys \
  -H "x-api-key: sk-..." -H "content-type: application/json" \
  -d '{ "name": "CI pipeline", "expiresAt": "2026-12-31T23:59:59.000Z" }'

curl -X DELETE http://localhost:3000/api/v1/api-keys/<id> -H "x-api-key: sk-..."
```

**Админ-операции (ключ аккаунта с ролью ADMIN):**

```bash
curl -H "x-api-key: $ADMIN_API_KEY" http://localhost:3000/api/v1/admin/users
curl -X PATCH http://localhost:3000/api/v1/admin/users/<id> \
  -H "x-api-key: $ADMIN_API_KEY" -H "content-type: application/json" \
  -d '{ "isActive": false }'
```

**Чат с ботом и нажатие кнопки (ключ USER):**

```bash
curl -X POST http://localhost:3000/api/v1/chat/messages \
  -H "x-api-key: sk-user..." -H "content-type: application/json" \
  -d '{ "content": "ping" }'          # ответ бота — по SSE /chat/stream

curl -X POST http://localhost:3000/api/v1/chat/button-callbacks \
  -H "x-api-key: sk-user..." -H "content-type: application/json" \
  -d '{ "callbackData": "settings:language:ru" }'

curl -N "http://localhost:3000/api/v1/chat/stream?apiKey=sk-user..."
```

**Ответ оператора с цитатой и кнопками (ключ ADMIN):**

```bash
curl -X POST http://localhost:3000/api/v1/mock-bot/conversations/<userId>/messages \
  -H "x-api-key: $ADMIN_API_KEY" -H "content-type: application/json" \
  -d '{ "content": "Уточните, пожалуйста",
        "replyToMessageId": "<messageId>",
        "buttons": [{ "title": "Да", "callbackData": "taxi:confirm" }] }'
```

**Telegram: завести бота, назначить целью, получить deep-link:**

```bash
curl -X POST http://localhost:3000/api/v1/telegram/bots \
  -H "x-api-key: $ADMIN_API_KEY" -H "content-type: application/json" \
  -d '{ "name": "Support", "botToken": "123456:ABC-DEF", "botUsername": "support_bot" }'

curl -X PUT http://localhost:3000/api/v1/admin/users/<userId>/telegram-target \
  -H "x-api-key: $ADMIN_API_KEY" -H "content-type: application/json" \
  -d '{ "telegramBotId": "<botId>" }'

curl -X POST http://localhost:3000/api/v1/telegram/launch -H "x-api-key: sk-user..."
# → { "url": "https://t.me/support_bot?start=<token>", "token": "<token>" }
```

**Такси: авторасчёт матрицы и список заказов (ключ ADMIN):**

```bash
curl -X POST http://localhost:3000/api/v1/taxi/price-matrix/auto-calc \
  -H "x-api-key: $ADMIN_API_KEY" -H "content-type: application/json" \
  -d '{ "price": 4900 }'

curl -H "x-api-key: $ADMIN_API_KEY" \
  "http://localhost:3000/api/v1/taxi/orders?status=NEW"
```

**Health check:**

```bash
curl http://localhost:3000/api/v1/health
```

Ответ содержит:

- Статус БД (connected/disconnected, latency)
- Статистику (количество пользователей и API-ключей)
- Информацию о сервере (hostname, platform, CPU, memory)

---

## 🗄 База данных

### PostgreSQL с pgvector

Проект использует образ `pgvector/pgvector:pg18` с поддержкой векторных типов данных для AI/ML задач.

**Параметры подключения:**

- Host: `localhost`
- Port: `5432`
- Database: `kaufman_bot`
- User: `kaufman`
- Password: `kaufman`

**Том данных:** `<repo-dir>_kaufman_bot_postgres_volume` (монтируется в `/var/lib/postgresql`;
префикс — имя compose-проекта, то есть имя каталога репозитория)

### MinIO (S3-совместимое хранилище)

Проект включает MinIO как S3-совместимое хранилище: сервис поднимается
`docker compose up -d` и подключается из MCP `minio-storage`, но бэкенд пока
не пишет в него (в `backend/src` нет S3-клиента и `MINIO_*` переменных).

**Образ:** `docker.io/bitnamilegacy/minio:2025.7.23-debian-12-r0`. Официальные
образы MinIO (`minio/minio` на Docker Hub и quay.io) сняты с публичной раздачи —
анонимный pull даёт `pull access denied`, из-за чего `npm run start:prod` падал
на `docker compose up -d` на чистом раннере. Взята последняя общедоступная
(в том числе анонимно) сборка того же `minio` из legacy-каталога Bitnami —
обратите внимание: её тег `latest` завис на 2025.5.24, поэтому фиксируем явный
`2025.7.23-debian-12-r0`. Образ по умолчанию работает под uid 1001, а том
`/data` записан root'ом, поэтому в compose явно указан `user: root` (иначе
`file access denied` при инициализации `.minio.sys`).

⚠️ Локальный том, созданный более новым официальным билдом (например
`RELEASE.2025-09-07`), при пересоздании контейнера на 2025.7.23 может быть
отклонён как «из будущей версии». Пока бэкенд в MinIO ничего не пишет, это
некритично: поможет пересоздание тома (`docker compose down` +
`docker volume rm <repo-dir>_kaufman_bot_minio_volume`). Действующий
контейнер с закэшированным старым образом продолжает работать как раньше —
смена образа применяется только при следующем `docker compose up -d`.

**Параметры подключения:**

- S3 API: `localhost:29000`
- Web Console: http://localhost:29001
- Login: `minioadmin` / `minioadmin123`

**Том данных:** `<repo-dir>_kaufman_bot_minio_volume` (монтируется в `/data`)

### Модели данных

Схема в `backend/prisma/schema.prisma` — 15 моделей:

| Модель                                                                                                               | Что хранит                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `User`                                                                                                               | аккаунт: `email`, `password` (scrypt), `role`, `isActive`, `timezone`, `language`, `telegramBotId` + `telegramChatId` (цель и привязка чата)                                           |
| `ApiKey`                                                                                                             | ключ доступа аккаунта: `key`, `name`, `isActive`, `expiresAt`; каскад по пользователю                                                                                                  |
| `Conversation`                                                                                                       | один диалог на пользователя (`userId` unique)                                                                                                                                          |
| `Message`                                                                                                            | строка диалога: `senderRole` (`USER`/`BOT`), `kind` (`TEXT`/`BUTTON`), `content` + снимки `buttons`, `channel`, `botName`, `operatorEmail`, `replyToId`, `telegramMessageId`, `readAt` |
| `BotPluginTask`                                                                                                      | outbox-строка диспатча плагину: `messageId` unique, статус `PENDING`/`PROCESSING`/`DONE`                                                                                               |
| `ButtonPreset`                                                                                                       | именованный набор inline-кнопок владельца (owner-scope CRUD)                                                                                                                           |
| `TelegramBot`                                                                                                        | реальный бот оператора: `botToken` (маскируется в DTO), `webhookSecret` (не отдаётся), `isActive`, `settings` (Json)                                                                   |
| `TelegramBindingToken`                                                                                               | одноразовый токен deep-link, по которому `/start` привязывает `chatId`                                                                                                                 |
| `TaxiCity`, `TaxiExtraService`, `TaxiCityPrice`, `TaxiDepartureSlot`, `TaxiPassengerOption`, `TaxiDriver`, `TaxiCar` | справочники такси: города с километражом, услуги с наценками (часть — `isCarFeature`), нормализованные цены пар, слоты, пассажиры, водители и машины                                   |
| `TaxiOrder`                                                                                                          | заказ **и** строка-автомат визарда: `status` (`DRAFT`/`NEW`/`CONFIRMED`/`COMPLETED`/`CANCELLED`), `draftStep`, снимки маршрута, услуг, машины и цен                                    |

Ключевая семантика снимков: `Message.buttons`, `Message.channel` и снимки
`TaxiOrder` копируются в строку в момент записи, поэтому последующие правки
пресетов, справочников и словарей не переписывают уже отправленные ответы и
подтверждённые заказы. `carId` заказа держит машину занятой, пока статус
`NEW`/`CONFIRMED`; `COMPLETED`/`CANCELLED` освобождают её автоматически.

### Prisma ORM

Проект использует Prisma 7+ с ESM-модулями.

**Основные команды:**

```bash
# Генерация SDK для тестов + Prisma Client
npm run generate

# Только Prisma Client
npm run generate:prisma

# Применение миграций
npm run prisma:migrate

# Создание новой миграции
npm run prisma:create -- migration_name

# Сброс базы данных
npm run prisma:reset
```

**Важно:** Все изменения схемы БД выполняются только через Prisma-миграции. Запрещено использовать `prisma db push` или raw SQL.

---

## 🎨 VS Code расширения

Проект рекомендует следующие расширения для VS Code (см. `.vscode/extensions.json`):

### Angular

- **angular.ng-template** — Angular language service
- **johnpapa.angular2** — Angular snippets

### NestJS

- **nestjs.snippets** — NestJS snippets

### Prisma

- **prisma.prisma** — Prisma language support

### TypeScript

- **dbaeumer.vscode-typescript** — TypeScript validation

### Formatter / Linter

- **esbenp.prettier-vscode** — Prettier formatter
- **oxc.oxc-vscode** — Oxlint (быстрый линтер)

### Testing

- **vitest.explorer** — Vitest test explorer
- **ms-playwright.playwright** — Playwright для E2E-тестов

### Docker

- **ms-azuretools.vscode-docker** — Docker tools

### Database

- **mtxr.sqltools** — SQL client
- **mtxr.sqltools-driver-pg** — PostgreSQL driver для SQLTools

### Git

- **eamodio.gitlens** — Git supercharged

### Editor helpers

- **editorconfig.editorconfig** — EditorConfig support
- **christian-kohler.path-intellisense** — Autocomplete filenames
- **christian-kohler.npm-intellisense** — Autocomplete npm packages
- **usernamehw.errorlens** — Highlight errors inline
- **yoavbls.pretty-ts-errors** — Better TypeScript errors

### PM2

- **june07.pm2-explorer** — PM2 process manager UI

**Установка всех рекомендованных расширений:**

```bash
code --install-extension angular.ng-template
code --install-extension johnpapa.angular2
code --install-extension nestjs.snippets
code --install-extension prisma.prisma
# ... и так далее для всех расширений из .vscode/extensions.json
```

---

## 🤖 MCP (Model Context Protocol) серверы

Проект интегрирован с MCP-серверами для расширения возможностей AI-ассистента.

**Где хранится конфигурация:**

- `.mcp.json` (корень проекта) — для Qoder, Claude Code и Cursor; при первом открытии проекта Qoder запросит подтверждение проектных MCP-серверов
- `.vscode/settings.json` (блок `mcp`) — для VS Code

В `.mcp.json` описаны шесть серверов (`postgres`, `minio-storage`, `github`,
`context7`, `sequential-thinking`, `playwright`). Серверы `browser-use` и `genui`
встроены в IDE (уровень пользователя) и в конфигурации проекта не нуждаются —
они помечены ниже.

### Доступные MCP-серверы

#### 1. **postgres** — Работа с PostgreSQL

Позволяет AI-ассистенту выполнять SQL-запросы к базе данных для отладки и анализа.

**Возможности:**

- Выполнение SELECT-запросов
- Просмотр структуры таблиц
- Анализ данных

**Пример использования:**

```
Попроси AI: "Покажи всех пользователей из базы данных"
AI выполнит: SELECT * FROM users LIMIT 10;
```

**Важно:** MCP-доступ только для чтения. Все изменения БД выполняются через Prisma-миграции.

#### 2. **minio-storage** — Объектное хранилище MinIO

Управление файлами в MinIO (S3-совместимое хранилище). Подключается к локальному MinIO из docker-compose.

**Параметры подключения:**

- Endpoint: `localhost:29000`
- Access Key: `minioadmin`
- Secret Key: `minioadmin123`
- Console: http://localhost:29001

**Возможности:**

- Загрузка/скачивание файлов
- Управление бакетами
- Генерация presigned URLs

#### 3. **playwright** — Браузерная автоматизация

Автоматизированное тестирование UI через браузер.

**Возможности:**

- Открытие страниц
- Клик по элементам
- Заполнение форм
- Скриншоты
- E2E-тестирование

#### 4. **browser-use** — Управление браузером _(встроен в IDE, не в `.mcp.json`)_

Высокоуровневые операции с браузером.

**Возможности:**

- Навигация по страницам
- Скриншоты
- Взаимодействие с DOM

#### 5. **context7** — Контекстная документация

Доступ к документации библиотек и фреймворков.

**Возможности:**

- Поиск по документации
- Получение примеров кода
- Resolve library IDs

#### 6. **genui** — Генерация UI _(встроен в IDE, не в `.mcp.json`)_

Создание UI-компонентов и виджетов.

**Возможности:**

- Показ виджетов
- Загрузка гайдлайнов

#### 7. **sequential-thinking** — Последовательное мышление

Инструмент для структурированного решения сложных задач.

**Возможности:**

- Декомпозиция задач
- Пошаговое решение
- Анализ проблем

#### 8. **github** — GitHub API

Официальный GitHub MCP Server (`ghcr.io/github/github-mcp-server`, запускается в Docker) для работы с репозиторием из AI-ассистента.

В `.mcp.json` сервер задан не образом напрямую, а через обёртку
`scripts/github-mcp-server.sh`: она резолвит токен и поднимает контейнер с
`stdio --toolsets=default,actions,notifications` (обёртка вынесена в файл, потому
что аргументы MCP-сервера не должны содержать shell-метасимволы). Нужен
запущенный Docker.

**Возможности:**

- Репозитории, ветки, файлы и коммиты (`search_repositories`, `get_file_contents`, `create_branch`, `push_files`)
- Issues: поиск, комментарии, обновления (`search_issues`, `list_issues`, `add_issue_comment`)
- Pull requests: создание, ревью, мерж (`create_pull_request`, `merge_pull_request`)
- GitHub Actions: статусы запусков, логи джобов, триггер воркфлоу (`actions_list`, `get_job_logs`, `actions_run_trigger`)
- Уведомления (`list_notifications`, `dismiss_notification`)

**Токен доступа** берётся из переменной окружения `GITHUB_PERSONAL_ACCESS_TOKEN`, а если она не задана — из GitHub CLI:

```bash
gh auth login   # однократная авторизация; проверить: gh auth status
```

Токен в репозитории не хранится.

### Проектные skills

В `.agents/skills/` лежат правила, которые агент применяет при работе с кодом:

| Skill                     | Что задаёт                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| `agent-memory-policy`     | Всю проектную память хранить в репозитории, а не в памяти агента                                    |
| `backend-module-topology` | Один AppModule; обёрточные Nest-модули — в BACKLOG.md с якорями                                     |
| `bot-plugin-menu`         | Контракт главного меню: `menu` с `title` `en`/`ru` и `open`, `editLast`/`navigation`, лимиты кнопок |
| `controller-dto-swagger`  | Каждый handler принимает и возвращает DTO-классы со Swagger-декораторами                            |
| `e2e-fixture-hygiene`     | E2E-тесты не трогают данные сид-админа; защищённый CRUD — через test-spawned ADMIN-ключ             |
| `git-onboarding-commit`   | Пересборка изменений в последовательность коммитов, удобную для ревью                               |
| `prisma-migrations-only`  | Схема БД меняется только через Prisma-миграции, без `db push` и raw SQL                             |
| `readme-auto-update`      | README синхронизируется с изменениями структуры, конфигурации и поведения проекта                   |
| `service-layer-split`     | CRUD сущности и use-case сценарии живут в разных сервисах; регистрация только в AppModule           |
| `openspec-*`              | Workflow OpenSpec: propose / apply / archive / sync / update / explore                              |

### Как использовать MCP

MCP-серверы автоматически доступны AI-ассистенту при работе с проектом. Просто опишите задачу на естественном языке:

**Примеры:**

- "Покажи последние 10 пользователей из базы"
- "Сделай скриншот главной страницы"
- "Загрузи файл в MinIO"
- "Проверь состояние API через браузер"
- "Покажи упавшие шаги в последнем запуске GitHub Actions"

---

## 📝 NPM-скрипты

### Корневые скрипты

| Команда                           | Описание                                                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm run install:all`             | Установка зависимостей backend и frontend                                                                                   |
| `npm run start:dev`               | Запуск dev-окружения (`./start-dev.sh`)                                                                                     |
| `npm run stop:dev`                | Остановка dev-окружения                                                                                                     |
| `npm run start:prod`              | Запуск prod-окружения (`./start-prod.sh`)                                                                                   |
| `npm run stop:prod`               | Остановка prod-окружения                                                                                                    |
| `npm run format`                  | Prettier в backend, затем во frontend (скрипта `format` там нет — упадёт; см. [Форматирование](#-форматирование-и-линтинг)) |
| `npm run generate`                | Генерация OpenAPI SDK + Prisma Client                                                                                       |
| `npm run prisma:migrate`          | Применение миграций (`prisma migrate deploy`)                                                                               |
| `npm run prisma:create -- <name>` | Создание новой миграции (`prisma migrate dev --name`)                                                                       |
| `npm run prisma:reset`            | Сброс базы данных                                                                                                           |
| `npm run prepare`                 | Установка husky-хуков (`prepare` вызывается самим `npm install`)                                                            |

### Backend скрипты

| Команда                       | Описание                                                                               |
| ----------------------------- | -------------------------------------------------------------------------------------- |
| `npm run build`               | Сборка backend (`nest build`)                                                          |
| `npm run start`               | Запуск backend                                                                         |
| `npm run start:dev`           | Запуск backend в dev-режиме с watch (`--env-file .env`)                                |
| `npm run start:debug`         | То же с инспектором отладки                                                            |
| `npm run start:prod`          | Запуск backend в prod-режиме (`NODE_ENV=production`, со статикой собранного фронтенда) |
| `npm run lint`                | Запуск Oxlint (`oxlint src/ test/`)                                                    |
| `npm run test`                | Unit-тесты (Vitest)                                                                    |
| `npm run test:watch`          | Unit-тесты в watch-режиме                                                              |
| `npm run test:cov`            | Покрытие кода                                                                          |
| `npm run test:e2e`            | E2E-тесты против запущенного backend (отдельный `vitest.config.e2e.ts`)                |
| `npm run generate`            | `openapi-ts` + `prisma generate`                                                       |
| `npm run generate:openapi-ts` | Генерация SDK для e2e из `swagger.json`                                                |
| `npm run generate:prisma`     | Только генерация Prisma Client                                                         |
| `npm run prisma:migrate:dev`  | `prisma migrate dev` (создание/применение dev-миграций)                                |
| `npm run prisma:status`       | Статус миграций                                                                        |
| `npm run prisma:studio`       | Prisma Studio (только из `backend/`)                                                   |
| `npm run format`              | Форматирование Prettier                                                                |

### Frontend скрипты

| Команда                         | Описание                                                           |
| ------------------------------- | ------------------------------------------------------------------ |
| `npm run start`                 | Запуск Angular dev-server (`ng serve`)                             |
| `npm run build`                 | Сборка frontend (в `../backend/client`)                            |
| `npm run watch`                 | Сборка в watch-режиме                                              |
| `npm run lint`                  | Angular ESLint (`ng lint`)                                         |
| `npm run test`                  | Unit-тесты (Jest + `@angular-builders/jest`)                       |
| `npm run test:e2e`              | E2E Playwright против запущенного стека (по дефолту :3000)         |
| `npm run test:e2e:prod`         | E2E против прод-стека (backend на :3000)                           |
| `npm run test:e2e:dev`          | E2E против dev-стека (Angular на :4200 + backend :3000)            |
| `npm run test:e2e:install`      | Скачивание браузера Chromium для Playwright                        |
| `npm run serve:ssr:kaufamn-bot` | Запуск Angular SSR-сервера (в этом проекте не используется в prod) |

---

## 🧪 Тестирование

### Backend (Vitest)

```bash
cd backend
npm run test          # Unit-тесты
npm run test:e2e      # E2E-тесты
npm run test:cov      # Покрытие кода
```

Масштаб на момент написания: 24 юнит-файла рядом с сервисами/контроллерами
(~345 тестов) и 15 e2e-файлов (~161 тест).

**E2E-тесты не поднимают приложение.** Они работают с реально запущенным
backend (по умолчанию `http://localhost:3000`) через типизированный SDK,
сгенерированный из OpenAPI-спецификации.

Порядок подготовки (выполняется один раз после изменений API):

```bash
cd backend
npm run start:dev                 # backend writes ./swagger.json at boot
npm run generate:openapi-ts       # swagger.json → test/generated/client
npm run test:e2e                  # tests hit the running backend
```

- Адрес backend переопределяется: `E2E_BASE_URL=http://localhost:3001 npm run test:e2e`
- `test/utils/activity-helper.ts` — обёртка над SDK (адаптация утилиты из
  opwork): хранит API-ключ в заголовке `x-api-key` клиента и читает SSE через
  `client.sse.get`. Там же живут HTTP-фикстуры: `ensureBackendRunning()`
  (падает с понятным сообщением, если backend не запущен), `loginAsAdmin()`,
  `registerAccount(email)`, `issueKey(body)`, `removeAccountAsAdmin(id)` и
  статики `adminApiKey()` / `isoFromNow(ms)`
- **Тесты не подключаются к базе.** Все фикстуры готовятся только через HTTP:
  `POST /auth/register` создаёт аккаунт, `POST /api-keys` — ключи с нужными
  свойствами (просроченный, отключённый, с будущим сроком), `PATCH /admin/users/:id`
  деактивирует аккаунт, `DELETE /admin/users/:id` убирает за собой
- `ADMIN_API_KEY` из `backend/.env` (сид-ключ администратора) обязателен для
  teardown; `test/utils/api-result.ts` — чтение `message`/`status` ответов
- `test/generated/client` — сгенерированный SDK; не форматируется Prettier-ом
  (см. `backend/.prettierignore`) и обновляется командой `generate:openapi-ts`
- **Файлы идут строго последовательно** (`fileParallelism: false` в
  `vitest.config.e2e.ts`): все спеки делят один живой бэкенд и общую dev-БД, а
  домены пересекаются — например, авторасчёт цен в `taxi-admin` переписывает
  пары всех городов, включая города e2e-визарда
- E2E-набор покрывает аккаунты и ключи (`auth`, `api-keys`, `admin-users`),
  инфраструктуру (`time`, `health` внутри `integration`), чат и консоль (`chat`,
  `mock-bot`, `button-presets`, `keyboard-buttons`), плагины (`plugins`,
  `settings-plugin`), Telegram (`telegram-bots`, `telegram-binding`) и такси
  (`taxi-admin`, `taxi-wizard`)
- Сидового администратора тесты не трогают: операторский CRUD идёт через
  test-spawned ADMIN (`POST /auth/register` +
  `PATCH /admin/users/:id { role: 'ADMIN' }`) — правила в
  [`.agents/skills/e2e-fixture-hygiene/SKILL.md`](.agents/skills/e2e-fixture-hygiene/SKILL.md)

### Frontend (Jest + Playwright)

```bash
cd frontend
npm run test              # Unit-тесты (Jest, jsdom)
npm run test:e2e:install  # один раз: скачать Chromium
npm run test:e2e          # E2E-тесты (Playwright, по умолчанию на :3000)
npm run test:e2e:prod     # E2E против прод-стека (backend на :3000)
npm run test:e2e:dev      # E2E против dev-стека (Angular на :4200 + backend на :3000)
```

**Масштаб на момент написания:** 16 Jest-наборов (~187 тестов) и один
Playwright-файл `e2e/dashboard.spec.ts` с четырьмя сценариями.

**E2E-набор ничего не запускает.** Тесты открывают реальный Chromium и работают
с живым стеком. Поддерживаются два режима:

**Prod-режим** (`npm run test:e2e:prod` или просто `npm run test:e2e`):
backend на `:3000` раздаёт собранный фронтенд через `ServeStaticModule`.
Нужно запустить: `npm run start:prod` из корня.

**Dev-режим** (`npm run test:e2e:dev`):
Angular dev-server на `:4200` с прокси `/api` на backend `:3000`.
Нужно запустить оба:

```bash
# Терминал 1: backend
cd backend && npm run start:dev

# Терминал 2: frontend
cd frontend && npm run start

# Терминал 3: тесты
cd frontend && npm run test:e2e:dev
```

Проверяется контракт UI и API: отдача собранного фронтенда, `GET /api/v1/health`
(карточки статуса и статистики), `EventSource` на `/api/v1/time/stream`, кнопка
«Обновить по REST» (`GET /api/v1/time`).

Чат, консоль, реестр Telegram-ботов и раздел `/taxi` в Playwright не входят — их
держат Jest-спеки компонентов (`chat`, `mock-bot`, `telegram-bots-admin`,
`taxi/*`, `session-restore`), а сквозные сценарии живут в backend-e2e. В
компонентных тестах в частности закреплены бейджи канала доставки (отправка и
фактическая доставка), подпись оператора почтой, рендер inline-клавиатуры и
правка пузыря на SSE-событии `edited` без дублирования сообщения.

### JUnit-отчёты

Оба проекта пишут JUnit XML — их забирает GitHub Actions и публикует как чеки:

| Отчёт                                 | Кто генерирует                          |
| ------------------------------------- | --------------------------------------- |
| `backend/test-results/junit.xml`      | `vitest.config.ts` (unit)               |
| `backend/test-results/e2e-junit.xml`  | `vitest.config.e2e.ts` (e2e)            |
| `frontend/test-results/junit.xml`     | `jest.config.js` (jest-junit)           |
| `frontend/test-results/e2e-junit.xml` | `playwright.config.ts` (reporter junit) |

---

## ⚙ CI/CD на GitHub Actions

### `ci.yml` — автоматически на каждый push в main

Два параллельных джоба: backend (`npm ci` → prisma generate → oxlint → nest build
→ Vitest) и frontend (`npm ci` → ng lint → ng build → Jest).
JUnit-отчёты публикуются шагом `dorny/test-reporter` (`reporter: jest-junit` —
у экшена нет значения `junit`, generic JUnit XML читает парсер jest-junit).

### `e2e-prod.yml` — ручной прогон живого прод-стека

Запускается из вкладки **Actions → E2E Prod → Run workflow**; в форме выбираются
две ветки одного монорепозитория:

| Поле              | Что берётся из ветки                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `backend_branch`  | `backend/` и корневая инфраструктура (docker-compose, ecosystem-prod, start/stop-скрипты) |
| `frontend_branch` | `frontend/`                                                                               |

Шаги джоба (один раннер, поэтому стек живёт внутри одного джоба):

1. checkout `backend_branch` + наложение `frontend/` из `frontend_branch` через
   `git archive` — второй `actions/checkout` на вложенный путь запускает
   `git submodule foreach` и падает (exit 128) на ref'ах, где gitlink `opwork/`
   не описан в `.gitmodules` (старые ветки/теги);
2. `npm ci` обоих проектов, `prisma generate`, `backend/.env` из `.env.example`;
3. `npm run start:prod` — docker compose (PostgreSQL/MinIO) → миграции → сборка
   фронта и бэка → PM2; далее ожидание `GET /api/v1/health`;
4. `npm run test:e2e` в backend (SDK по реальному API) и в frontend (Playwright);
5. публикация обоих JUnit-отчётов в чеки (`dorny/test-reporter`) и загрузка
   артефактов (HTML-отчёт Playwright, трейсы, XML);
6. `npm run stop:prod` — всегда (`if: always()`), даже если тесты упали;
7. финальный шаг красит джоб, если любая из e2e-подводок провалилась.

Отдельный шаг `Dump stack diagnostics on failure` (`if: failure()`) печатает
`pm2 list`, хвост PM2-логов, `docker compose ps` и `logs`, слушающие порты
3000/5432 и имена переменных из `backend/.env` (значения не выводятся): старт
падает задолго до тестов, и без этого дампа разбирал бы причину повторный прогон.

Прогоны не параллелятся (`concurrency.group: e2e-prod`), потому что занимают
порты 3000/5432/29000 на хосте раннера.

### `openspec-qoder.yml` — OpenSpec-цикл через issues (Qoder Agent)

Переносит `propose → update/apply → archive` из IDE в GitHub: навешивание лейбла
`openspec:propose` на issue создаёт чанж и отдельный PR, комментарии
`/qoder update …` и `/qoder apply` правят артефакты и генерят реализацию в том же PR,
а слияние PR в `main` автоматически архивирует чанж. Если агенту не хватает данных,
он публикует вопросы комментарием в issue — ответ той же командой (`/qoder propose
<ответы>`) перезапускает маршрут с полным тредом issue. Все ветки запускаются только по
действиям хозяина репозитория (`OWNER` или роль `admin` на репо) и используют
фиксированную модель Qoder (`--model`, по умолчанию тир `Efficient`).

Полная настройка (GitHub App `qoderai`, секрет `QODER_PERSONAL_ACCESS_TOKEN`, лейбл,
branch protection для прямого push архива) — в [`docs/openspec-github-actions.md`](docs/openspec-github-actions.md).

---

## 📐 Форматирование и линтинг

### Prettier

- **Backend** — конфиг `backend/.prettierrc` (`singleQuote: true`,
  `trailingComma: "all"`) и `backend/.prettierignore`; скрипт `format`
  проходится по `src/` и `test/`.
- **Frontend** — собственного конфига и скрипта `format` нет, prettier не входит в
  зависимости проекта: файлы правятся с дефолтными настройками напрямую.

```bash
cd backend && npm run format
cd frontend && npx prettier --write "src/**/*.ts" "src/**/*.html" "src/**/*.css"
```

> Корневой `npm run format` вызывает `npm run format --prefix backend` и затем
> `--prefix frontend` — на фронтенде это падает с `Missing script: "format"`.
> Используйте команды выше.

### Oxlint и angular-eslint

Линтеры в двух проектах разные, и оба запускаются в CI на каждый push:

```bash
cd backend && npm run lint    # oxlint src/ test/, правила в backend/oxlint.json
cd frontend && npm run lint   # ng lint, конфигурация в frontend/eslint.config.mjs
```

### Husky pre-commit hook

`.husky/pre-commit` форматирует изменённые файлы `backend/` и `frontend/`. Он
устанавливается скриптом `prepare: husky` из корневого `package.json`, то есть
только после `npm install` **в корне репозитория**; если корневая установка не
выполнялась, `core.hooksPath` не указывает на `.husky` и хук не запускается.

Хук после форматирования делает `git add backend/` и `git add frontend/` — он
добавляет в коммит все изменения этих директорий, а не только изначально
проиндексированные файлы. При разбивке изменений на маленькие логичные коммиты
это надо учитывать.

---

## 🔐 Безопасность

- **Не коммитьте** файл `backend/.env` (содержит секреты)
- Измените `ADMIN_PASSWORD` и `ADMIN_API_KEY` в продакшене; в `.env.example`
  стоят заглушки `change-me` (они же для `USER1_*`/`USER2_*`), и `SeedService`
  заводит аккаунты именно по ним
- Защищённые эндпоинты требуют действующий API-ключ (`ApiKeyGuard`): ключ
  проверяется по заголовку `x-api-key`, затем по `?apiKey=`; отключённый или
  просроченный ключ, а также неактивный пользователь дают `401`
- В ответах секрет ключа маскируется (первые 8 символов + `…`)
- `admin/users/*` доступны только роли `ADMIN` (`AdminGuard`, иначе `403`);
  удалить собственный аккаунт нельзя, а ключи другого владельца редактируются
  только им самим (`403`)
- Разделы консоли, пресетов, Telegram-ботов и такси (`mock-bot`,
  `button-presets`, `telegram/bots`, `taxi/*`) закрыты парой
  `ApiKeyGuard + AdminGuard`
- Токен Telegram-бота — write-only поле: в БД он хранится как есть, но в DTO
  отдаётся замаскированным (`первые 6 … последние 4`), а `webhookSecret` не
  возвращается наружу никогда
- Единственный публичный эндпоинт — `POST /api/telegram/webhook/:botId` (он же
  вне версионирования). Telegram присылает в `X-Telegram-Bot-Api-Secret-Token`
  секрет бота; несовпадение или отсутствие заголовка дают `403`, апдейт не
  обрабатывается
- Гейт транспорта: если пользователь привязан к выключенному боту, отправка
  сообщения даёт `409` до записи в БД — вместо тихо недоставленной реплики
- Чужие ресурсы не различаются по статусу: отсутствующий и чужой `id` дают
  одинаковый `404`, чтобы не раскрывать существование записи
- Используйте HTTPS в продакшене (webhook-URL строится из
  `TELEGRAM_WEBHOOK_BASE_URL`, поэтому для реального бота там должен быть
  публичный HTTPS-адрес)
- Регулярно обновляйте зависимости (`npm audit`)

---

## 🐛 Решение проблем

### Ошибка `PrismaConfigEnvError: Cannot resolve environment variable: DATABASE_URL`

**Причина:** Отсутствует файл `backend/.env`

**Решение:**

```bash
cp backend/.env.example backend/.env
```

Или просто запустите `npm run start:dev` — скрипт автоматически создаст `.env`.

### Ошибка `ENOTEMPTY` при `npx prisma migrate deploy`

**Причина:** Конфликт кэша npm

**Решение:**

```bash
# Очистите кэш npx
rm -rf ~/.npm/_npx/*
```

### Контейнер PostgreSQL не запускается

**Причина:** Несовместимость с PostgreSQL 18+ при монтировании тома

**Решение:** Убедитесь, что в `docker-compose.yml` том смонтирован в `/var/lib/postgresql` (не в `/var/lib/postgresql/data`), и `PGDATA` установлен в `/var/lib/postgresql/data/pgdata`.

### Frontend dev-server блокирует запросы от tunnel

**Причина:** Angular dev-server блокирует неизвестные хосты

**Решение:** Проверьте `frontend/angular.json` — секция `serve.options.allowedHosts` должна содержать хост туннеля.

### В dev-режиме на http://localhost:3000 открывается страница фронтенда

**Причина:** `NODE_ENV=production` установлен явно или через `.env`

**Решение:** Убедитесь, что `NODE_ENV` не установлен в dev-окружении. В `start:dev` скрипте `NODE_ENV` не задаётся — фронтенд живёт на порту 4200.

### Сообщения из Telegram не приходят, при этом ответы в Telegram уходят

**Причина:** `TELEGRAM_WEBHOOK_BASE_URL` пуст или не задан. Тогда регистрация
вебхука просто пропускается: при старте бэкенда в лог падает единственный warn
`TELEGRAM_WEBHOOK_BASE_URL is not set — webhook registration skipped`, а все
последующие `syncById`/`unregisterByToken` молча возвращаются. Исходящие при
этом работают — отправитель использует только `botToken`.

**Решение:** укажите в `backend/.env` публичный HTTPS-адрес бэкенда (в dev — URL
туннеля) и перезапустите приложение либо нажмите «Запустить бота» в
`/telegram-bots`, чтобы вебхук зарегистрировался сразу.

### `409 Telegram bot is disabled — switch the bot on or change your target`

**Причина:** сработал гейт транспорта: пользователь привязан к боту с
`isActive = false`, поэтому сообщение не пишется в историю и никуда не
доставляется.

**Решение:** включите бота в `/telegram-bots` (нужна роль `ADMIN`) или
переназначьте цель пользователя: `PUT /api/v1/admin/users/:id/telegram-target`.

### SSE-события доходят не во всех запросах после `start:prod`

**Причина:** `ChatEventsService` — in-memory RxJS `Subject`, без внешнего
брокера. В режиме PM2 `cluster` с `instances > 1` подписчик и писатель могут
оказаться в разных процессах.

**Решение:** держите `instances: 1` в `ecosystem-prod.config.cjs`. Вынос потока
событий за пределы процесса — [BACKLOG](BACKLOG.md), пункты #1–#2.

---

## 🤝 Участие в проекте

Проект открыт для обсуждения и предложений:

- нашли баг или хотите предложить улучшение — создайте
  [Issue](https://github.com/kaufman-bot/kaufman-bot/issues);
- хотите обсудить решение из видео — пишите в комментариях на любой площадке
  или в Issue;
- перед PR полезно заглянуть в [`docs/`](docs) и
  [`.agents/skills/`](.agents/skills): `docs/architecture.md` и
  `docs/decisions.md` объясняют принятые развилки, `docs/pitfalls.md` — уже
  разобранные баги, `docs/testing.md` — как устроены e2e-наборы. Skills
  содержат жёсткие правила: DTO со Swagger-декораторами, миграции только
  через Prisma, атомарные коммиты, синхронизация README, e2e hygiene,
  модульная топология, разделение сервисов и политика проектной памяти.

---

## 📄 Лицензия

UNLICENSED

---

## 👤 Автор

**Ильшат Хамитов** — fullstack-разработчик, автор видео-серии.

- Сайт и блог: [site15.ru](https://site15.ru)
- GitHub: [github.com/EndyKaufman](https://github.com/EndyKaufman)
- Видео-серия: [site15.ru/#videos](https://site15.ru/#videos)

Вопросы и предложения по проекту — через
[Issues](https://github.com/kaufman-bot/kaufman-bot/issues) в репозитории.
