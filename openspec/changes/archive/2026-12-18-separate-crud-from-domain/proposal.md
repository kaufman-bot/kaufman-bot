# Proposal

## Why

CRUD-код и доменная логика перемешаны: на бэкенде все контроллеры, сервисы и DTO лежат в общих плоских папках `controllers/`, `services/`, `dto/`, на фронтенде CRUD-страницы такси соседствуют с доменными страницами (чат, ордера, цены) в `src/app/` и `taxi-admin/`. Каждая новая CRUD-сущность требует ручного copy-paste: на бэкенде — повторение guard-пары ApiKeyGuard+AdminGuard, Swagger-аннотаций и валидационных хелперов (`requireName`, `requireNonNegativeInt`); на фронтенде — дословное дублирование `pageStyles`, триплетов сигналов `items/loading/error`, формы с `submitAttempted/submitting/formError` и computed-валидаторов в `taxi.service.ts` (7 ресурсов) и пяти компонентах taxi-admin. Это замедляет добавление новых справочников и расползает одинаковый код по десяткам файлов.

## What Changes

- **Бэкенд: разделение папок.** Вместо плоских `src/controllers/`, `src/services/`, `src/dto/` появляются `src/crud/` (CRUD-контроллеры, сервисы, DTO) и `src/domain/` (контроллеры и сервисы с бизнес-логикой, плагины). Общая инфраструктура (guards, prisma, utils, constants, interfaces, seed) остаётся на корне `src/`.
- **Бэкенд: дженериковый CRUD-стек.** Абстрактные базовые классы `CrudService` (list/create/update/remove с хуками валидации, проверки уникальности и каскадов) и `CrudController` (единый guard-конверт и обработчики) — конкретные контроллеры/сервисы становятся тонкими конфигурациями с явными Swagger-декораторами.
- **Фронтенд: разделение папок.** `src/app/crud/` — дженериковые CRUD-примитивы и CRUD-страницы (справочники такси, админка ботов); `src/app/domain/` — доменные страницы и сервисы (чат, дашборд, mock-bot, ордера, цены, логин). Инфраструктура (navbar, auth.guard, auth.interceptor, session.service, utils) остаётся на корне `app/`.
- **Фронтенд: дженериковые CRUD-примитивы.** Базовый `CrudDataSource<T>` (сигналы items/loading/error + load/create/update/remove с авто-перезагрузкой), `CrudGridComponent` (таблица по конфигурации колонок) и `CrudFormComponent` (форма по конфигурации полей с inline-валидацией) — пять копипастных страниц taxi-admin и god-сервис `taxi.service.ts` схлопываются в тонкие конфигурации.
- **Разделение taxi.service.ts.** CRUD-часть (справочники) переезжает в `crud/`, доменные операции (ордера, ценовая матрица, autoCalc) — в `domain/`.
- **Без изменения API.** Маршруты, формы запросов/ответов, коды ошибок и Swagger-схемы сохраняются 1:1; это чистый рефакторинг структуры кода с появлением внутренних переиспользуемых примитивов.
- **Документация и правила.** Обновляются `docs/architecture.md`, README бэкенда/фронта; новая конвенция «как добавить CRUD-сущность через дженериковый стек» фиксируется в `.agents/skills/`.

## Capabilities

### New Capabilities

- `generic-crud`: дженериковый CRUD-стек проекта — обязательные примитивы (базовые CRUD-сервис/контроллер на бэкенде; CrudDataSource/CrudGrid/CrudForm на фронтенде), контракты их хуков и правило «новые CRUD-сущности реализуются через стек, а не копипастом».
- `crud-domain-layering`: структура кода — обязательное разделение `crud/` и `domain/` на бэкенде и фронтенде, критерии отнесения файла к CRUD или домену и место общей инфраструктуры.

### Modified Capabilities

<!-- Не модифицируются: ни одно наблюдаемое поведение API/UI не меняется; существующие спеки (button-presets, api-key-login, user-chat и др.) описывают поведение, а не раскладку файлов -->

## Impact

- **Бэкенд:** перемещение ~30 файлов (`backend/src/controllers/*`, `services/*`, `dto/*` → `crud/` и `domain/`), правка импортов (ESM с суффиксом `.js`), `app.module.ts`; новые `crud/crud.service.ts`, `crud/crud.controller.ts`; перенос колокационных `*.spec.ts` вместе с исходниками; `swagger.json` не меняется (декораторы сохраняются на конкретных классах).
- **Фронтенд:** перемещение страниц и сервисов в `app/crud/` и `app/domain/`, правка `app.routes.ts`; новые `crud/crud-data-source.ts`, `crud/crud-grid.component.ts`, `crud/crud-form.component.ts`; переписывание пяти taxi-admin-страниц и `taxi.service.ts` на примитивы; колокационные `*.spec.ts` обновляются.
- **Тесты:** e2e-спеки бэкенда ходят через сгенерированный SDK по HTTP — не зависят от раскладки файлов и не меняются; юнит-тесты переносятся с файлами. Обязателен прогон `tsc --noEmit`, oxlint, prettier, юнит- и e2e-тестов.
- **Документация:** `docs/architecture.md`, `backend/README.md`, `frontend/README.md`, новый skill `.agents/skills/crud-domain-structure/SKILL.md`.
