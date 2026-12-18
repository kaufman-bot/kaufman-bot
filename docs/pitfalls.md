# Подводные камни и баги

Формат записи:

- **Symptom** — что видит разработчик, когда наступает.
- **Root cause** — почему происходит.
- **Fix / pattern** — как чинить.
- **Boundary** — когда правило применимо / истекает.

Если факт относится к архитектурной развилке — ссылка на
[decisions.md](decisions.md); если это жёсткое правило — ссылка на skill.

---

<a id="nest-multi-provider"></a>

## Nest не собирает несколько `useClass`-провайдеров одного токена в массив

**Symptom.** В рантайме `@Inject(BOT_PLUGINS) plugins: BotPlugin[]` приходит
**одним** экземпляром, не массивом. `this.plugins.find(...)` падает с
`TypeError: this.plugins.find is not a function`. Юнит-тесты зелёные — баг
виден только в e2e против живого бэкенда, и в PM2-логах уходит в
проглатывающий `try/catch`+`Logger.error`.

**Root cause.** NestJS (в отличие от Angular) хранит **одну** привязку на
токен; повторная `{ provide: TOKEN, useClass: X }` перезаписывает
предыдущую. Массива не получается.

**Fix.** Один раз предоставить токен через `useFactory` + `inject`-список,
а каждый плагин — как обычный provider:

```ts
providers: [
  PingPongPlugin,
  TimePlugin,
  SettingsPlugin,
  {
    provide: BOT_PLUGINS,
    useFactory: (pingPong, time, settings) => [pingPong, time, settings],
    inject: [PingPongPlugin, TimePlugin, SettingsPlugin], // порядок == приоритет диспетчера
  },
];
```

Код — в
[`backend/src/app.module.ts`](../backend/src/app.module.ts).
Проверка: `npx tsc --noEmit` не ловит; только `npm run test:e2e` или
рантайм.

**Boundary.** Любой дизайн с N стратегиями / хендлерами / валидаторами под
одним токеном в Nest: всегда требовать e2e-проверку реального DI. При
переходе на auto-discovery (`@Injectable()` + `Modules.scan`) правило
пересматривается (см. [BACKLOG.md](../BACKLOG.md)).

---

<a id="supertest-types-esm"></a>

## `Cannot find module 'supertest/types'` в NestJS e2e при ESM/nodenext

**Symptom.** IDE / `tsc --noEmit -p tsconfig.json` ругается на
`test/*.e2e-spec.ts` — не резолвится `import { App } from 'supertest/types'`.
`nest build` проходит (исключает `test/`), но проверка типов в редакторе
падает.

**Root cause.** В проекте `"type": "module"` и `moduleResolution: "nodenext"`.
`@types/supertest@7` (v7.2.1) **не** объявляет `exports` в `package.json`,
а тип `App` лежит в `types.d.ts` и не реэкспортируется из корневого
`index.d.ts`. Под `nodenext` импорт сабпата требует объявления в `exports`
— его нет.

**Fix.** Убрать хрупкий сабпатовый импорт и дженерик `App` у
`INestApplication<App>` в тестах. Типизация `getHttpServer()` чуть теряется,
но тест рабочий. Относительный импорт из `node_modules/@types/supertest/types.d.ts`
ломается при пересборке — его не делать.

**Boundary.** Пока `@types/supertest@7` не добавит `exports`, и в проекте
останется `type: module` + `nodenext`. **Не** пытаться чинить подменой
`moduleResolution` — это сломает остальной ESM-стек.

**Диагностика.** `tsc --noEmit -p tsconfig.json` (не `tsconfig.build.json`) —
только там видны ошибки тестов, скрытые из prod-билда.

---

<a id="activity-helper-stateful"></a>

## `ActivityHelper` stateful — один инстанс = один API-ключ

**Symptom.** Тест, который «переключает» пользователей через
`helper.loginAsAdmin(); helper.loginByApiKey(otherKey);`, ведёт себя
непредсказуемо: запросы, которые ожидались от `otherKey`, уходят от
предыдущего.

**Root cause.** `ActivityHelper` реализован поверх `client.setConfig({
headers: { 'x-api-key': … } })` — это мутация **общего** конфига
@hey-api-клиента, а не request-level override. После `setConfig` заголовок
живёт до следующего `setConfig`.

**Fix.** Каждый ADMIN / USER — **свой** инстанс `ActivityHelper`:

```ts
const admin = new ActivityHelper(); // сид-ключ, только admin/users ops
const adminA = new ActivityHelper(); // свой spawn-нутый ADMIN
const adminB = new ActivityHelper(); // второй spawn-нутый ADMIN
await adminA.loginByApiKey(adminAKeyFromRegister);
await adminB.loginByApiKey(adminBKeyFromRegister);
```

Паттерн `spawnAdmin(tag)` — в
[`../.agents/skills/e2e-fixture-hygiene/SKILL.md`](../.agents/skills/e2e-fixture-hygiene/SKILL.md).

**Boundary.** Пока ActivityHelper не переведён на request-scoped
`headers`-параметры SDK. Любые тесты, где два actor'а дёргают один SDK
последовательно, **обязаны** плодить отдельные инстансы.

---

<a id="seed-admin-mutation"></a>

## `afterAll` чистит кнопки / ключи боевого сид-админа

**Symptom.** В один прекрасный момент у `admin@kaufman.bot` пропадают
реальные продуктовые `ButtonPreset`-ы.

**Root cause.** `afterAll` в e2e-спеках делает `admin.loginAsAdmin()` +
цикл `for (const owner of [admin, admin2]) { … Remove all }` — удаляются
пресеты **сид-админа**, то есть боевые.

**Fix.** Все CRUD-проверки ведутся через **test-spawned** ADMIN'ов
(`adminA`/`adminB`), сид-админ остаётся только для `admin/users`
`register`/`PATCH`/`DELETE` по test-созданным id. Cleanup-цикл проходит по
`[adminA, adminB]`, сид-админ **не** enumerates. FK `onDelete: Cascade` даёт
belt-and-braces при `removeAccountAsAdmin`.

**Boundary.** Полное правило —
[`e2e-fixture-hygiene`](../.agents/skills/e2e-fixture-hygiene/SKILL.md).
Самопроверка:

```bash
grep -RnE 'admin\.sdk\.[a-zA-Z]+(Remove|Delete|Update|Create)V1' \
  backend/test/*.e2e-spec.ts
```

---

<a id="github-actions-gitlink"></a>

## GitHub Actions: второй `actions/checkout` падает на gitlink без `.gitmodules`

**Symptom.** Шаг с `actions/checkout@v4` на **другой** ref в отдельный
каталог падает с:

```
fatal: No url found for submodule path 'opwork' in .gitmodules
Error: Process completed with exit code 128.
```

При этом `actions/checkout` основного ref проходит.

**Root cause.** Каталог `opwork/` записан в индексе как **gitlink** (mode
`160000 commit`), но секции `[submodule "opwork"]` в `.gitmodules` нет.
`actions/checkout` вызывает `git submodule foreach --recursive`, который в
такой конфигурации возвращает 128. В post-фазе это warning, в основной —
fail.

**Fix (два шага).**

1. **Оформить сабмодуль** — добавить в
   [`.gitmodules`](../.gitmodules):

   ```ini
   [submodule "opwork"]
     path = opwork
     url = https://github.com/site15/opwork.git
   ```

   и держать `opwork/` в [`.gitignore`](../.gitignore), чтобы рабочая копия
   не мозолила `git status`. CI сабмодуль **не** инициализирует.

2. **Заменить второй checkout** — в
   [`.github/workflows/e2e-prod.yml`](../.github/workflows/e2e-prod.yml)
   используется один `actions/checkout` основного ref + overlay из второй
   ветки через CLI:
   ```bash
   git fetch --no-tags --depth=1 origin \
     "+refs/heads/<fe-branch>:refs/remotes/origin/<fe-branch>"
   # fallback на refs/tags, если ветка — тег
   git ls-tree --name-only <ref> -- <dir>
   git archive <ref> <dir> | tar -x
   ```
   Работает в shallow-клоне; даёт два независимых ref без вложенного `.git`.

**Boundary.** Пока в репозитории возможны gitlink-записи. Несуществующий ref
в archiving-скрипте должен давать **явную** ошибку шага, а не «успех с
пустым деревом».

---

<a id="github-actions-cleanup-exit1"></a>

## Cleanup-шаг CI красит job, когда старт не состоялся

**Symptom.** Реальный шаг упал на `start:prod`; cleanup (`pm2 delete all` /
`stop:prod`) возвращает `exit 1`, и job становится красным **из-за cleanup**,
скрывая первопричину.

**Root cause.** `pm2 delete` в состоянии «нет ни одного процесса» возвращает
1; `stop:prod` наследует это.

**Fix.** На cleanup-шагах — `continue-on-error: true`. Паттерн — в
[`.github/workflows/e2e-prod.yml`](../.github/workflows/e2e-prod.yml).

**Boundary.** Только cleanup. На тестовых/сборочных шагах `continue-on-error`
запрещён.

---

<a id="serve-static-exact-swagger"></a>

## ServeStatic wildcard не покрывает точные `/swagger` и `/swagger/`

**Symptom.** В prod `GET /swagger` отдаёт Angular `index.html`, а не Swagger
UI; `/swagger-json` и `/swagger/` ведут себя как исключённые, а корень —
нет.

**Root cause.** Паттерн `exclude: ['/swagger/{*path}']` в
[`@nestjs/serve-static`](https://github.com/nestjs/serve-static) матчит
«что-то после слэша» и **не** матчит сам `/swagger` (и `/swagger/` с
trailing-слэшем) — см. `isRouteExcluded` в исходниках.

**Fix.** Явно добавить отдельные записи: `'/swagger'`, `'/swagger/'` —
или держать Swagger UI **под префиксом** `/api` (тогда общий exclude
`/api/{*path}` их накрывает). В текущем проекте
[`backend/src/app.module.ts`](../backend/src/app.module.ts) оставлены два
паттерна `'/api/{*path}'` и `'/swagger/{*path}'`; при расширении перечня —
сверять с `isRouteExcluded`.

**Boundary.** Пока `SwaggerModule.setup('swagger', ...)` регистрируется без
`/api`-префикса.

---

<a id="hey-api-required-headers"></a>

## `@ApiHeader({ required: true })` + SDK = «header required» в каждом вызове

**Symptom.** В e2e-спеках на guard-эндпоинтах SDK требует передать заголовок
в `options.headers`, хотя `ActivityHelper` уже поставил `x-api-key`
глобально. Компиляция падает на ~45 местах.

**Root cause.** @hey-api/openapi-ts типизирует обязательный header как
поле в `options`, и даже при `securitySchemes` глобальный config клиента не
снимает требование.

**Fix.** На guard-эндпоинтах `@ApiHeader({ required: false })` — заголовок
всё равно проверится `ApiKeyGuard`-ом в рантайме. Это **конвенция** проекта;
объяснение — в
[`controller-dto-swagger`](../.agents/skills/controller-dto-swagger/SKILL.md).

**Boundary.** Пока `ActivityHelper.setConfig({ headers: { 'x-api-key': … }
})` остаётся основным способом аутентификации в e2e.

---

<a id="hey-api-query-type"></a>

## `@ApiQuery` без `type: String` даёт `query?: { x?: unknown }` в SDK

**Symptom.** SDK генерирует опциональный объект query с `unknown`, TS-лидер
не даёт читать поле как `string`.

**Root cause.** Без явной схемы `@ApiQuery({ name: 'x' })` даёт `schema: {}`,
SDK типизирует как `unknown`.

**Fix.** Всегда: `@ApiQuery({ name: 'x', type: String })` (или конкретный
`Schema` для объекта). Аналогично —
`@ApiUnauthorizedResponse({ type: ErrorDto })` вместо пустого, иначе error
типизирован `unknown`.

---

<a id="prisma-camelcase-quoting"></a>

## Prisma camelCase-колонки требуют кавычек в raw-SQL

**Symptom.** MCP `postgres query` падает: `column bp.owner_id does not
exist`, хотя Prisma схема показывает `ownerId`.

**Root cause.** Prisma `@@map("button_presets")` меняет **имя таблицы**, но
колонки рендерятся как `ownerId` (без `@map`). В PostgreSQL некавыченные
идентификаторы приводятся к lower-case, `ownerId` → `ownerid`.

**Fix.** Цитировать: `bp."ownerId"`. Пример:

```sql
SELECT u.email, count(bp.id)
FROM users u
LEFT JOIN button_presets bp ON bp."ownerId" = u.id
GROUP BY u.email;
```

**Boundary.** Только для колонок, не помеченных `@map` в snake_case. Либо
согласовывать схему через `@map("owner_id")` — тогда кавычки не нужны.

---

<a id="sdk-empty-options"></a>

## Методы @hey-api SDK требуют `options` — даже пустой `{}`

**Symptom.** `admin.sdk.listConversations()` не проходит `tsc` — SDK
генерирует сигнатуру с параметром `options`.

**Root cause.** Конфиг `operations: { strategy: 'single' }` делает options
**обязательным** параметром.

**Fix.** Явно передавать `{}`: `admin.sdk.listConversations({})`.

**Boundary.** Пока `strategy: 'single'`.

---

<a id="e2e-unique-email"></a>

## Коллизия email в e2e: `409 Conflict`

**Symptom.** При параллельном или повторном прогоне e2e `POST /auth/register`
возвращает 409 — `email` уже есть в БД.

**Root cause.** Тесты работают против **живой** БД (`docker-compose`, не
in-memory).

**Fix.** Уникальный email-суффикс на каждый `it()`:

```ts
const email = `t${Date.now()}@test.local`;
await admin.registerAccount(email);
```

**Boundary.** Пока e2e не идут против транзакции/отката (и так и останется —
проект сознательно использует HTTP-фикстуры вместо Prisma).

---

<a id="readcount-stale"></a>

## `unreadCount` обнуляется предыдущим чтением

**Symptom.** e2e проверяет `unreadCount === N`, получает `0`.

**Root cause.** `MockBotService.getConversationMessages` помечает сообщения
как прочитанные (`readAt`), и **предыдущий** вызов уже обнулил счётчик.

**Fix.** Пересоздать фикстуру (отправить новое сообщение) **перед**
assert'ом, либо читать unread через отдельный эндпоинт без побочного
эффекта.

---

<a id="inactive-key-owner-only"></a>

## Деактивация чужого ключа через `PATCH /api-keys/:id` недоступна админу

**Symptom.** Админ не может деактивировать чужой ключ, `PATCH` → 403.

**Root cause.** `/api-keys/*` scope-нут по владельцу. Для админ-операций
нужен `PATCH /api/v1/admin/users/:id` (`{ isActive: false }` на **юзере**),
не на ключе.

**Fix.** Тесты деактивированного ключа создают его через
`activity.issueKey({ isActive: false })` на **своём** аккаунте; админ
использует `PATCH /admin/users/:id`.

---

<a id="playwright-dev-vs-prod"></a>

## Playwright на `:3000` падает, если бэкенд в dev-режиме

**Symptom.** `npm run test:e2e` из frontend падает по таймауту: `GET /`
→ 404.

**Root cause.** `ServeStaticModule` подключается **только** при
`NODE_ENV === 'production'` (см. [architecture.md](architecture.md#prod-раздача-фронтенда-servestatic)).
В dev (`nest start --watch`) SPA не раздаётся.

**Fix.** Либо прод-стек (`npm run start:prod`), либо
`E2E_BASE_URL=http://localhost:4200 npm run test:e2e` (ng serve + proxy).

---

<a id="pm2-npm-wrapper"></a>

## `script: 'npm'` + `exec_mode: 'cluster'` теряет application-логи

**Symptom.** `pm2 logs kaufman-bot-backend` пустой, хотя Nest пишет
`Logger.log`.

**Root cause.** PM2 в cluster-режиме перехватывает stdout/stderr только у
процесса, который он сам форкнул. Обёртка `npm run start:prod` форкает
**дочерний** `node`, чьи логи PM2 не видит.

**Fix.** В
[`ecosystem-prod.config.cjs`](../ecosystem-prod.config.cjs) —
`script: 'dist/main.js'` + `node_args: --env-file=${__dirname}/backend/.env`
(абсолютный путь, потому что `cwd` уже `backend`, а cluster-worker может
chdir-нуться). **Не** возвращать npm-обёртку.

---

<a id="env-file-mandatory"></a>

## `backend/.env` обязателен даже для `prisma generate`

**Symptom.** `PrismaConfigEnvError: Cannot resolve environment variable:
DATABASE_URL` — на `npx prisma generate` / `migrate`.

**Root cause.** [`backend/prisma.config.ts`](../backend/prisma.config.ts)
использует `import 'dotenv/config'` и `env('DATABASE_URL')`.

**Fix.** `cp backend/.env.example backend/.env`; `start-dev.sh` /
`start-prod.sh` делают это автоматически.

**Boundary.** Пока `prisma.config.ts` не переведён на env-фолбеки без
DATABASE_URL.

---

<a id="mcp-not-loaded"></a>

## MCP-сервер в `.mcp.json` ≠ доступный в текущей сессии

**Symptom.** Вызов `CallMcpTool('github', ...)` падает: «tool not found»,
хотя `github` описан в [.mcp.json](../.mcp.json).

**Root cause.** Qoder физически подключает только разрешённые серверы; их
видно в каталоге `~/.config/Qoder/<hash>/SharedClientCache/projects/<project>/mcps/`.
Отсутствие подкаталога сервера = отсутствие в сессии. При первом открытии
проекта IDE просит подтвердить; после правок `.mcp.json` — `/mcp reload`.

**Fix / workaround.** Проверить каталог `mcps/`; при недоступности GitHub —
работать через `gh` CLI (`gh run list`, `gh run view --log-failed`,
`gh pr view`). Тот же источник данных, не зависит от MCP.

---

<a id="postgres-read-only"></a>

## MCP `postgres query` — только чтение

**Symptom.** Попытка `INSERT`/`UPDATE` через MCP выглядит успешно, но ломает
миграционный state и расходится с seed'ом.

**Root cause.** MCP `postgres` подключён к живой БД `kaufman_bot`. Любая
запись в обход Prisma-миграций и сервисов **не** попадает в `_prisma_migrations`
и **не** воспроизводится на другой машине.

**Fix.** Использовать только `SELECT`. Изменения идут через HTTP API
(эндпоинты), сервисы и Prisma-миграции.

---

<a id="dorny-reporter-junit"></a>

## `dorny/test-reporter` не принимает `reporter: junit`

**Symptom.** GitHub Actions: все шаги (lint/build/tests) зелёные, падает
только «Publish test results» с ошибкой
`Input variable 'reporter' is set to invalid value 'junit'`.

**Root cause.** В `dorny/test-reporter` (v1 и v3) валидный набор:
`dart-json`, `dotnet-trx`, `flutter-json`, `java-junit`, `jest-junit`,
`mocha-json`, `rspec-json`, `swift-xunit`. Значения `junit` **нет**; проверка
input выполняется **до** чтения файлов, поэтому XML валидность не спасает.

**Fix.** Для vitest junit XML и jest-junit одинаково подходит
`reporter: jest-junit` — парсер читает общую схему
`testsuites/testsuite/testcase` и группирует по `classname`. Плюс джобе
нужны `permissions: { contents: read, checks: write }` — экшен создаёт
check-runs.

**Boundary.** Правка
[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) и
[`e2e-prod.yml`](../.github/workflows/e2e-prod.yml). Для экшенов других
авторов generic-junit может быть валидным — сверяться с `action.yml`
конкретного тега.

---

<a id="ng-lint-cascade"></a>

## Красный CI: «Publish test results» маскирует первый упавший шаг

**Symptom.** Frontend-job красный, «Publish test results» падает последним;
реальный виновник — **`ng lint`** (`@typescript-eslint/no-unused-vars`) или
unit-тесты, остановившие job до публикации JUnit.

**Root cause.** Порядок шагов в
[`ci.yml`](../.github/workflows/ci.yml): install → lint → build → test →
publish. Если lint/test падают, `junit.xml` не создаётся, publish падает
вторично. `npm test` и `ng build` локально линт **не** запускают, поэтому
дефект уходит в CI незамеченным.

**Fix.** Диагностика: смотреть `conclusions` **всех** steps
(`gh run view <id> --log` или MCP `github actions_get`) и брать **первый**
unsuccessful, а не последний. Типовой неиспользуемый binding —
`catch (e)` / `catchError((err)` / `error: (err) =>` — убрать параметр
(`catch {` — optional catch binding). Профилактор: `npm run lint` перед
каждым коммитом фронтовых правок. `if: always()` на publish-шаге **не**
спасает, когда файл физически не создан.

**Boundary.** Не путать с [dorny-reporter-junit](#dorny-reporter-junit) —
там XML есть, но `reporter` неверный.

---

<a id="npm-ci-prisma-preinstall"></a>

## `npm ci` падает на Prisma preinstall — это **не** peer-конфликт

**Symptom.** После удаления зависимости `npm ci` выдаёт «Prisma only supports
Node.js versions 20.19+/22.12+/24+»; ошибка принимается за ERESOLVE от
сбрасываемого пакета.

**Root cause.** Локальный shell на Node 23 (в то время как
[.nvmrc](../.nvmrc) = 24); preinstall-скрипт Prisma 7 проверяет версию Node и
падает раньше, чем npm доходит до peer-разрешения.

**Fix.** Проверять разрешимость graph'а отдельно:

```bash
npm ci --ignore-scripts       # пропускает preinstall
# или на целевой Node:
bash -lc 'source ~/.nvm/nvm.sh && nvm use 24 && cd backend && npm ci'
```

Окончательная проверка — всегда на Node из `.nvmrc`.

**Boundary.** Только для пакетов с preinstall-проверками. Не путать с
реальным ERESOLVE.

---

<a id="ssr-eventsource"></a>

## Angular SSR падает на `new EventSource` в конструкторе сервиса

**Symptom.** `npm run build` / prerender фронтенда:
`ReferenceError: EventSource is not defined`.

**Root cause.** `ssr: true` + `prerender: true` в
[`frontend/angular.json`](../frontend/angular.json) — Angular инъецирует
сервисы на сервере во время prerender'а; `EventSource` / `window` /
`localStorage` существуют **только** в браузере.

**Fix.** Оградить браузерный код через `isPlatformBrowser`:

```ts
@Injectable({ providedIn: 'root' })
export class DashboardService {
  constructor(@Inject(PLATFORM_ID) platformId: object /* … */) {
    if (!isPlatformBrowser(platformId)) return;
    // SSE, setInterval, HttpClient calls
  }
}
```

То же верно для `localStorage` в `SessionService`. В Jest guard тоже нужен —
jsdom **не** знает `EventSource`; заглушка вынесена в
[`frontend/src/jest-globals.ts`](../frontend/src/jest-globals.ts) и
подключается через `setupFiles` (см.
[jest-setup-double-init](#jest-setup-double-init)).

---

<a id="nest-sse-type-field"></a>

## Nest `@Sse` + `type`: браузерный `onmessage` не ловит именованное событие

**Symptom.** Клиент подключается к SSE, сервер пишет сообщения, но
`es.onmessage` не вызывается.

**Root cause.** `SseMessageEvent` с полем `type: 'Date'` уходит как
**именованное** событие `event: Date\n`; браузерный `onmessage` срабатывает
только на событие по умолчанию (`message`). Плюс `data` проходит через
`JSON.stringify`, и `new Date()` уходит как `"2026-…"` в кавычках —
`new Date(e.data)` = `Invalid Date`.

**Fix.** Убрать `type`, отдавать структуру `{ time: new Date().toISOString() }`
и читать как `JSON.parse(e.data).time`. При необходимости поддержать
именованное событие — `es.addEventListener('Date', ...)` как fallback.

Пример —
[`backend/src/domain/controllers/time.controller.ts`](../backend/src/domain/controllers/time.controller.ts),
[`frontend/src/app/domain/dashboard/dashboard.service.ts`](../frontend/src/app/domain/dashboard/dashboard.service.ts).

---

<a id="jest-setup-double-init"></a>

## `@angular-builders/jest`: двойная инициализация TestBed

**Symptom.** `npm test` из frontend:
`Cannot set base providers because it has already been called`.

**Root cause.** `@angular-builders/jest` уже вызывает `setupZoneTestEnv`
внутри; добавление `jest-preset-angular/setup-jest` в `setupFilesAfterEach`
или в `setupFiles` инициализирует зону вторично.

**Fix.** **Не** дублировать setup-файл `jest-preset-angular`. Свой stub
(`EventSource`, `matchMedia`) — в `setupFiles`, **не** в
`setupFilesAfterEach`. Если нужен `setupFilesAfterEach` — пользовательский,
не preset'овский.

**Boundary.** Пока `@angular-builders/jest@19` + `jest-preset-angular@14` —
паттерн не меняется.

---

<a id="prisma-7-seed"></a>

## Prisma 7 + генератор `prisma-client`: сид нужен NestJS-сервисом

**Symptom.** Standalone `prisma/seed.mjs` / `prisma/seed.ts` не резолвит
`s../generated/prisma/client.js` (проблема ESM → .ts). Даже через `tsx`
падает на `new PrismaClient(...)` → «Expected arguments: 1, got 0».
Отдельно — `nest start --env-file=.env` молча игнорирует флаг, сид читает
`process.env.ADMIN_EMAIL === undefined`.

**Root cause.**

1. Генератор `prisma-client` в Prisma 7 кладёт **`.ts`**-исходники в
   `src/generated/prisma`, чистый Node не умеет их резолвить; конструктор
   `PrismaClient` требует `PrismaPg`-адаптер (`new PrismaPg({ connectionString })`).
2. `nest start` не пробрасывает Node-флаги дочернему процессу; нужен явный
   `node --env-file=.env …`.

**Fix.**

- Сид — **NestJS-сервис** с `OnApplicationBootstrap`
  ([`backend/src/seed/seed.service.ts`](../backend/src/seed/seed.service.ts));
  регистрация в `AppModule`.
- Пароли — через `scrypt` из
  [`backend/src/utils/hashPassword.ts`](../backend/src/utils/hashPassword.ts).
- Dev-скрипт — `node --env-file=.env node_modules/.bin/nest start`;
  prod — `node --env-file=.env dist/main.js`. См.
  [decisions.md#node---env-file](decisions.md#node---env-file).

**Boundary.** Не применимо к legacy-генератору `prisma-client-js`, где
`@prisma/client` реэкспортирует клиент и `.mjs`-сид работает.

---

<a id="e2e-env-setup-file"></a>

## `.env` в e2e грузится через `test/setup-env.ts`; юниты — нет

**Symptom.** e2e падает: «ADMIN_API_KEY is not set; the e2e suite needs
it…»; юниты зелёные.

**Root cause.** `dotenv`-загрузка `.env` в TypeScript-коде проекта происходит
только в **двух** местах (ни одно не относится к рантайму Nest):

- [`backend/prisma.config.ts`](../backend/prisma.config.ts) — `import
'dotenv/config'` для Prisma CLI (generate/migrate).
- [`backend/test/setup-env.ts`](../backend/test/setup-env.ts) —
  `dotenv.config({ path: resolve(import.meta.dirname, '../.env') })`
  абсолютным путём, подключён через `setupFiles: ['test/setup-env.ts']` в
  [`vitest.config.e2e.ts`](../backend/vitest.config.e2e.ts). **Юниты**
  ([`vitest.config.ts`](../backend/vitest.config.ts)) его не загружают.

`dotenv` по умолчанию **не** перезаписывает уже выставленные `process.env` —
`ADMIN_API_KEY` / `E2E_BASE_URL` из shell/CI имеют приоритет.

**Fix.** e2e полагаются на `backend/.env`; если файла нет — `dotenv.config()`
молча ничего не загружает, и `ActivityHelper.adminApiKey()` падает с явной
ошибкой. Перед прогоном — `cp backend/.env.example backend/.env` (делается
`start-dev.sh` / `start-prod.sh`).

**Boundary.** Только e2e-Vitest. Runttime-процесс Nest dotenv **не**
использует — там `node --env-file`.

---

<a id="verify-password-rangeerror"></a>

## `verifyPassword` бросает `RangeError`, а не `false`, на битом hex-хэше

**Symptom.** Тест/код ждёт `expect(verifyPassword('pw', 'not-hex:not-hex')).toBe(false)`,
но получает `RangeError: Input buffers must have the same byte length` из
`crypto.timingSafeEqual`.

**Root cause.** [`backend/src/utils/hashPassword.ts`](../backend/src/utils/hashPassword.ts)
парсит `storedHash.split(':')` → `Buffer.from(hash, 'hex')`. Node обрезает
строку до первого невалидного hex-символа, поэтому «мусор» даёт пустой буфер;
`scryptSync(...)` возвращает 64 байта, и `timingSafeEqual(64, 0)` кидает
`RangeError` вместо `false`.

**Fix.** В юнитах использовать `await expect(...).toThrow(RangeError)` (или
синхронный `expect(() => verifyPassword(...)).toThrow(RangeError)`) для
заведомо невалидных stored-hash значений; контракт «вернуть false» гарантирован
только для `null`/`undefined`/`''`/осмысленного `salt:hash` формата. Правку
самого utils (guard на длину буфера) держать в BACKLOG как отдельный
независимый fix — сейчас не делается, чтобы не ломать существующие тесты.

**Boundary.** Только `verifyPassword` в этом проекте. Другой вызов
`timingSafeEqual` в коде — не затронут.

**См. также:** решение не тянуть bcrypt —
[decisions.md](decisions.md#scrypt-not-bcrypt).

---

<a id="http-in-constructor-interceptor-cycle"></a>

## HTTP-запрос в конструкторе сервиса, который инжектит его собственный интерцептор, молча не отправляется

**Symptom.** После F5 пользователь снова видит страницу входа, хотя ключ лежит
в `localStorage` (ключ не потерялся — `GET /api/v1/auth/me` в DevTools Network
просто **не появляется**, ошибок в консоли тоже нет). В юнитах с
`HttpTestingController` тот же симптом: `expectOne('/api/v1/auth/me')` →
«found none», при этом `verify()` в `afterEach` говорит «Expected no open
requests» — запрос не создаётся вообще.

**Root cause.** `SessionService` в конструкторе делал `http.get('/auth/me')`,
а `authInterceptor` (регистрируется в `withInterceptors`) делает
`inject(SessionService)`. Цепочка интерцепторов резолвится на момент
`subscribe()`, когда экземпляр `SessionService` **ещё строится**: получается
циклическая DI-зависимость, исключение из неё уходит в RxJS-обёртку
(`hostReportError` / `console.error`) и проглатывается собственным
`catchError`-«заглушкой» сервиса. `profile` остаётся `null`, guard, который
синхронно читает `isAuthenticated()`, редиректит на `/login`.

**Fix / pattern.**

- Никакого HTTP в конструкторах root-сервисов, чьи методы вызывает
  интерцептор. Проверку вынести в идемпотентный метод (`restore()` с флагом
  `restoreStarted`) и запускать из `provideAppInitializer`, а также
  оборонительно из точки ожидания (`whenReady()`).
- Guards не читают сигнал «в лоб», а ждут `whenReady()`
  (`ReplaySubject<void>(1)` + `take(1)`), иначе они решают до ответа сервера.
  Ответ проверки ограничить `timeout()`, иначе зависший запрос блокирует
  навигацию навсегда.
- Сохранённый ключ стирать только при явном отказе сервера (`401`/`403`);
  `status 0`/`5xx`/timeout — сбой связи, ключ остаётся.

**Boundary.** Любой root-сервис Angular (standalone-приложение, функциональные
интерцепторы), запрашиваемый из интерцептора. В тестах: boot-запрос появляется
только после явного `restore()` — `router.navigate()` сам по себе его не
создаёт, потому что guard вызывается асинхронно, и `expectOne` сразу после
`navigate` падает.

**См. также:**
[api-key-login → «Восстановление сессии при перезагрузке страницы»](../openspec/specs/api-key-login/spec.md),
BACKLOG #10.

---

<a id="httptestingcontroller-match-removes"></a>

## `HttpTestingController.match()` изымает запросы из open-списка

**Symptom.** `expect(httpMock.match(URL).length).toBe(1)` проходит, а
`httpMock.expectOne(URL)` сразу после него падает с «found none»; либо
`verify()` в `afterEach` сообщает про «open requests», которые тест уже
«закрыл».

**Root cause.** `match()` не только фильтрует, но и **удаляет** совпадения из
`this.open` (то же делает `expectOne`/`expectNone`). Поэтому проверка «ровно
один запрос» через `match().length` + последующий `expectOne` физически
несовместимы.

**Fix.** Считать запросы через `expectOne(URL)` (он их и закрывает), а
«больше нет» — через `expectNone(URL)`. Каждый созданный запрос обязан быть
`flush`’нут/`error`’нут в самом тесте, иначе `verify()` в `afterEach` поймает
его.

**Boundary.** Только `@angular/common/http/testing` (v19). Поведение `match()`
документировано в его JSDoc: «Requests returned through this API will no longer
be in the list of open requests».

---

<a id="ngmodel-number-input"></a>

## `input[type=number]` + `[ngModel]` кладёт в сигнал число, а не строку

**Symptom.** Юнит-тест формы такси: после программного `input`-ивента на поле
«Километраж» computed-валидатор падает
`TypeError: this.formDistance(...).trim is not a function` при следующем
`detectChanges()`. В рантайме ввод «85» молча превращает строковый сигнал
формы в число.

**Root cause.** Angular автоматически вешает `NumberValueAccessor` на
`input[type=number][ngModel]`; его `registerOnChange` конвертирует значение
перед `ngModelChange` (`''` → `null`, числоподобное → `Number`). Формы же
хранят ввод в строковых сигналах и конвертируют `Number(...)` при сабмите —
`.trim()` на числе взрывается.

**Fix.** Числовые поля админских форм делать `type="text"` +
`inputmode="numeric"`, не полагаясь на `NumberValueAccessor`: сигнал остаётся
строкой, «abc» не съедается браузером до валидации (сообщение «целое число
≥ 0» показывается корректно). Паттерн —
[`cities.component.ts`](../frontend/src/app/crud/taxi/cities.component.ts)
(поля distanceKm/surcharge/count). Альтернатива — `String($event ?? '')` в
каждом `ngModelChange` — не используется из-за шаблонного шума.

**Boundary.** Пока формы админки хранят ввод в строковых сигналах
(`signal('')`). Если форма переходит на `ReactiveFormsModule` с
`FormControl<number>`, accessor становится полезным — правило пересмотреть.

---

<a id="ngmodel-async-setvalue"></a>

## `[ngModel]` откладывает `control.setValue` микротаской — программный ввод затирается

**Symptom.** Юнит-тест Angular-формы: `fixture.detectChanges()`, затем
`input.value = 'Клин'` + `dispatchEvent(new Event('input'))`. Сигнал и
FormControl остаются пустыми, DOM-значение — тоже; submits идут с пустой
моделью. Симптом плавающий: иногда значение доходит (если между CD и вводом
был `await`), иногда нет.

**Root cause.** `NgModel._updateValue` планирует
`resolvedPromise.then(() => control.setValue(bindingValue))` на каждое
изменение `[ngModel]`-биндинга, включая первый рендер. Zone.js/стек
микротасок отрабатывают эту очередь между вводом и CD: `setValue` идёт по
пайплайну control→view (`writeValue` устаревшего значения) и затирает и DOM,
и (при emit-модели) сигнал. В браузере пользователи вводят после
стабилизации — гонка видна только в тестах, где ввод и CD синхронны.

**Fix.** Перед программным вводом дренировать очередь:
`await fixture.whenStable()` (или явный `await Promise.resolve()`) после
первого `fixture.detectChanges()`. Паттерн —
[`cities.component.spec.ts`](../frontend/src/app/crud/taxi/cities.component.spec.ts),
первая строка `fillForm`. Альтернатива — задавать состояние через сигналы
компонента (`formName.set(...)`) вместо DOM-событий, но тогда не
тестируется view→model-плайн.

**Boundary.** Тесты с `[ngModel]` + программный ввод. Не путать с
[ngmodel-number-input](#ngmodel-number-input) — там меняется тип значения,
здесь — тайминг записи.

---

<a id="template-map-bracket"></a>

## Обращение к `Map` по ключу в шаблоне Angular возвращает `undefined`

**Symptom.** Страница рендерится, но список строк пуст (или «0 rows» в
Jest-спеке), хотя данные в сигнале есть. Ошибок в консоли нет — просто ветка
`@if (map[key]; as item)` ни разу не срабатывает.

**Root cause.** `[key]` в шаблоне компилируется в property-access, а у `Map`
нет свойств-ключей — нужен `.get(key)`. Angular не проверяет это на этапе
компиляции (типизируется как `any`/`undefined`), поэтому падение тихое.

**Fix.** Для lookup-таблиц, используемых в шаблонах, строить `Record` через
`Object`-литерал вместо `Map`: индексация `record[key]` в шаблоне работает.
Паттерн — `cityById` в
[`prices.component.ts`](../frontend/src/app/domain/taxi/prices.component.ts).
Если нужен именно `Map` — вызывать `.get()` явно в шаблоне.

**Boundary.** Шаблонные выражения с индексацией. В TypeScript-коде
компонента `Map` использовать можно без ограничений.

---

<a id="template-arrow-functions"></a>

## Стрелочные функции запрещены в шаблонах Angular (NG5002)

**Symptom.** Сборка падает: `NG5002: Parser Error: Missing expected )` /
`Unexpected token ')'` на выражении вида
`{{ items.map((f) => f.name).join(', ') }}` — при этом `npm test` может быть
зелёным (Jest-транспилятор soft-warning'ит вместо ошибки).

**Root cause.** Шаблонный парсер Angular не поддерживает стрелочные функции
и method chaining поверх них — это ограничение синтаксиса выражений, а не
проверка типов.

**Fix.** Выносить преобразование в метод компонента:
`carFeaturesLabel(car)` в
[`drivers.component.ts`](../frontend/src/app/crud/taxi/drivers.component.ts)
вместо inline `car.features.map((f) => ...)` в шаблоне. Плоские вызовы
(`join`, тернарники) в шаблонах допустимы.

**Boundary.** Любое шаблонное выражение с `=>`. Если проект переедет на
Angular с поддержкой функций в шаблонах (экспериментальные флаги), правило
пересмотреть.

---

<a id="jest-mockrejectedvalueonce-realm"></a>

## `mockRejectedValueOnce` в Angular Jest-тестах уходит в необработанный reject

**Symptom.** Юнит-тест компонента с `mockRejectedValueOnce` на методе-сервисе:
компонент корректно ловит ошибку (`.form-error` рендерится, вызовы
подсчитываются), но тест всё равно падает с `TaxiApiError: ...` как
«uncaught exception» — ошибка уходит в jsdom `reportException`, стек указывает
на строку создания мока.

**Root cause.** jest-mock создаёт rejected-promise через
`this._environmentGlobal.Promise.reject(value)` — Promise **окружения**
(jsdom), а не тот, что патчится zone.js для кода приложения. Цепочка
`await` компонента (zone-patched) не полностью «усыновляет» чужой promise:
поведение зависит от тайминга дренирования микротасок, поэтому тест
периодически ловит необработанный reject. `mockRejectedValue` (не Once)
наследует тот же механизм.

**Fix.** Для rejection-сценариев в Angular-тестах использовать
`mockImplementationOnce(async () => { throw new TaxiApiError('...') })` —
async-функция возвращает promise того же реалма, что и `await` компонента.
Паттерн —
[`orders.component.spec.ts`](../frontend/src/app/domain/taxi/orders.component.spec.ts),
тест «shows the API error and restores the row status on failure».

**Boundary.** Тесты Angular-компонентов с зоной и rejection-моками jest.
Чистый Node/Vitest без зоны не воспроизводит — правило не переносить.
Если jest-mock начнёт создавать reject тем же Promise, что и приложение,
правило пересмотреть.

<a id="actions-run-blocks-silent-failure"></a>

## Зелёный прогон Actions при битом `run:`-блоке

**Symptom.** `openspec-qoder.yml` завершается `success`, но PR нет / комментарий пустой /
`change=` не доходит до следующего шага. Логи шага при этом без ошибки: пайплайн
`... | awk '{print $2}'` или `gh pr view --head …` отдаёт пустоту с кодом 0.

**Root cause.** Три независимых причины, каждая маскируется под успех:
(1) `gh pr view` не принимает `--head` — у него ветка позиционный аргумент (`--head` есть
только у `pr list`/`pr create`), и `gh pr views --help` тоже возвращает 0, печатая справку
`gh pr`, поэтому «проверка через --help» не работает; (2) заголовок issue с переводом
строки попадает в `$GITHUB_OUTPUT` как `title=…` + мусорная строка без `=` — вторая половина
тихо теряется; (3) `jq -r 'fromjson? …'` без `-R` на stream-json (по строке на объект)
не даёт ни одной строки.

**Fix.** Флаги `gh` проверять `tests/openspec-qoder/lint-gh-flags.sh` (он строит allowlist из
`gh <cmd> --help` и список подкоманд — из `gh <top> --help`), ссылки `steps.*.outputs.*` —
`lint-refs.sh`, поведение шагов — `tests/openspec-qoder/run-tests.sh` с двойниками `gh`/`npm`.
В воркфлоу: `title` схлопывать `tr '\n\r\t' '   '` и обрезать пробелы `sed`-ом (`$(...)`
срезает только `\n`, хвостовой пробел после `tr` остаётся), маркер читать
`grep -oE "MARKER:[[:space:]]*[A-Za-z0-9._-]+" | sed -E 's/^[^:]+:[[:space:]]*//'`, а не `awk`
по пробелу.

**Boundary.** Bash-логика GitHub Actions этого воркфлоу. `actionlint`/`shellcheck` её не
покрывают: они не знают CLI-контракт `gh` и семантику `$GITHUB_OUTPUT`.

<a id="bash-test-harness-false-green"></a>

## Ложно-зелёные проверки в самом тестовом харнессе

**Symptom.** Суита bash-тестов рапортует `FAIL: 0`, но дефект, который она «проверяет»,
в воркфлоу остаётся.

**Root cause.** Проверка считается пройденной, хотя её инструмент не выполнился: inline-awk
падал с `runaway regular expression` (кодогенерированный скрипт с литеральными апострофами),
мок `npm` делал двойной `shift` на флаге `-g` и никогда ничего не устанавливал, мок
`openspec` отвечал 0 без бинарника, `assert_contains "title выходит одной строкой" "Make"`
искал подстроку, которая остаётся на месте и при битом шаге, `timeout 20 wait_healthy` не
запускает shell-функцию (rc=127, и все ассерты группы падали бы одновременно). Отдельный
случай — состояние между кейсами: нечищеный `$HOME/.qoder` и `comments_posted.txt` делают
негативные проверки позитивными.

Две ошибки соответствия окружению раннера найдены в самом харнессе позже.
(1) Шаги запускались `bash script`,
тогда как раннер зовёт `run:` как `bash --noprofile --norc -e -o pipefail`: шаг, который на
раннере упал бы на первой ненамеренной ошибке, в тесте проходил зелёным, а падение внутри
конвейера (`git ls-tree … | grep -q`) не замечалось вовсе. (2) Экстрактор игнорировал
`working-directory` (и шаговый, и `defaults.run.working-directory` джоба), поэтому относительные
пути проверялись не в том каталоге. Разбор `defaults:` через `closeblk()` усугублял ошибку:
`closeblk` пишет `mode=backmode` и обнуляет его, поэтому выход по dedent уводил парсер в
пустой режим — `ci.yml` распадался в 0 шагов, то есть в «зелёную» суиту без единого теста.

**Fix.** Каждый линтер/мок вынести в отдельный файл и покрыть самопроверками на фикстурах
(битая — обязан упасть, корректная — обязан молчать). Прогон `mutation-check.sh` возвращает
известные дефекты по одному: база обязана быть зелёной, каждый мутант — убитым. Негативные
кейсы начинать с `clear_comments`/`rm -rf "$HOME/.qoder"`, `kill_sandbox` обязан вернуть
`cwd` и `HOME` (из удалённого `HOME` `gh` не читает `--help`). Совпадение с режимом
раннера обеспечено в `lib.sh`: те же флаги bash (`STEP_SHELL_OPTS`), `STEP_TIMEOUT` (зависший
шаг = rc 124, а не навсегда висящая суита) и `cd` в `working-directory` из MANIFEST.
Поверх этого `tests/e2e-prod/run-tests.sh` первой группой проверяет сам харнесс: число
извлечённых run-блоков сверяется с `grep -c '^        run:'` по YAML, а `working-directory` — по MANIFEST, так что
регрессия экстрактора видна сразу. npm-двойник логирует `@$(basename $PWD)`, поэтому «шаг
выполнился не в своём каталоге» падает поведенчески, а не по чтению текста шага.

**Boundary.** Локальные bash-суиты с двойниками в `PATH` (`tests/openspec-qoder`,
`tests/ops-scripts`, `tests/e2e-prod`). Правило переносится на любой харнесс, где проверка —
это скрипт, а не библиотека с ненулевым кодом возврата; особенно на харнесс, который
исполняет чужой код (извлечённый из YAML), — там расхождение с реальным shell-режимом и
каталогом даёт ложную зелёность молча.

<a id="mawk-printf-percent-c"></a>

## `printf '%c' 39` даёт `3`, а не апостроф (mawk-ловушка)

**Symptom.** Сгенерированный bash-скрипт передаёт в `awk -v sq="$(printf '%c' 39)"` символ
`3` вместо `'`; регексп вида `echo ['"]KEY[=<]` внутри одинарных кавычек ломает программу
awk и линтер молча ничего не находит (или находит 34 ложных срабатывания).

**Root cause.** Bash-овский `printf '%c'` берёт **первый символ** операнда, а не его числовой
код: `printf '%c' 39` → `3`, `printf '%c' '\047'` → `\`. Одновременно awk-программа,
обёрнутая в одинарные кавычки shell, не может содержать литеральный апостроф — он
завершает эту кавычку. Проверено на этом хосте (`awk` → `/usr/bin/mawk`).

**Fix.** Апостроф получать самим awk: `AWK_SQ="$(awk 'BEGIN { printf "%c", 39 }')"` и передавать
`awk -v sq="$AWK_SQ"`. В скобочных выражениях не забывать `["']`, а не только `[']`.

**Boundary.** Любая генерация awk-программ из bash на mawk 1.3.4 (ubuntu-latest и этот хост);
в gawk есть `gensub`/`flush`, которых нет в mawk — их тоже не использовать.

<a id="docker-inspect-unbounded-health-wait"></a>

## `while [ "$(docker inspect … 2>/dev/null | grep …)" != … ]` висит вечность

**Symptom.** `start-dev.sh` останавливается на «Waiting for PostgreSQL to be healthy...»
и не выходит никогда, даже если контейнер не создан (опечатка в имени, `docker compose up`
не поднял сервис, healthcheck не определён).

**Root cause.** `docker inspect` пишет ошибку в `stderr` (который заглушён), stdout пуст,
`grep -o` ничего не находит, сравнение с `"Status":"healthy"` ложно, `sleep 2` повторяет цикл.
Ни кода ошибки, ни таймаута нет; `set -e` не помогает — команда не завершается с ошибкой.

**Fix.** `scripts/docker-health.sh`:`wait_healthy` с конечным числом попыток
(`HEALTH_WAIT_TRIES`/`HEALTH_WAIT_INTERVAL`), явными исходами `missing|exited|dead` →
ненулевой код + подсказка `docker compose logs`, и `no-healthcheck` → успех (иначе ждём
заведомо неизвестное). Поведение покрыто `tests/ops-scripts/run-tests.sh` на двойнике `docker`
и проверяется мутантом «вечный цикл» в `tests/ops-scripts/mutation-check.sh`.

**Boundary.** `start-dev.sh`/`start-prod.sh` этого репозитория. Тот же паттерн вреден в любом
скрипте, где `2>/dev/null` внутри условия `while`: пустой ввод отличить от «не готово» нельзя.

<a id="actions-inline-context-shell"></a>

## `${{ inputs.* }}` внутри `run:` превращает значение в shell-код

**Symptom.** `e2e-prod.yml` при запуске из формы с безобидным именем ветки работает; при
имени со special-символами шаг падает с `unexpected EOF` или — хуже — выполняет произвольные
команды. Ни `actionlint`, ни `yamllint` этого не видят.

**Root cause.** GitHub подставляет `${{ … }}` в текст шага **до** запуска shell, поэтому
кавычки вокруг подстановки — часть шаблона, а не защита: строка `fe='${{ inputs.frontend_branch }}'`
с значением `evil'; touch pwned; #` разворачивается в `fe='evil'; touch pwned; #'`. Для
`workflow_dispatch` это не RCE со стороны внешнего мира (нужен доступ на запись в репозиторий),
но сломать прод-прогон одним апострофом в имени тега — достаточно.

**Fix.** Значения контекста передавать через `env:` (`FRONTEND_REF: ${{ inputs.frontend_branch }}`)
и использовать `"$FRONTEND_REF"`. То же касается `steps.*.outcome` в `echo`-аннотациях. Проверка
— `tests/e2e-prod/run-tests.sh`: шаг наложения frontend/ исполняется в песочнице с реальным
`git`, а значение `inputs.frontend_branch` подставляется ровно так же, как это делает раннер
(`${EXPR_NNN}`), включая кейс с апострофом; мутант «вернуть inline-подстановку» убит в
`tests/e2e-prod/mutation-check.sh`.

**Boundary.** Все `run:`-блоки этого репозитория. В `openspec-qoder.yml` inline-подстановка
встречается только в `name:`/`if:`/`with:` (там shell не исполняется) и в текстах, которые
заранее валидируются `lint-refs.sh`; правило «значение контекста — только через env»
распространяется на новые шаги.

<a id="husky-pre-commit-stages-whole-dir"></a>

## `pre-commit` стейджит всю директорию и молча прощает падение форматтера

**Symptom.** В коммит попадают файлы, которые не стейджились; либо `git commit` зависает/
падает на `npx prettier`; либо `npm run format` в корне падает после backend.

**Root cause.** `.husky/pre-commit` без `set -e`: неудачный `npm run format` не блокировал
коммит. `cd backend && npm run format` форматировал весь `src/`, а затем `git add backend/`
стейджил всю рабочую копию. `cd ..` при неудачном первом `cd` уходил выше репозитория.
Во `frontend` не было ни `prettier` в зависимостях, ни `.prettierrc` — `npx prettier` в не-TTY
спрашивает разрешение на установку, а при успехе переписывает код дефолтными правилами.
Отдельно: корневой `npm run format` ссылался на отсутствующий `format` во `frontend`.

**Fix.** Хук переписан: `set -euo pipefail`, разбор staged-файлов через
`git diff --cached --name-only --diff-filter=ACM -z` + `read -d ''` (пути с пробелами),
форматирование ровно этих файлов `./node_modules/.bin/prettier`, `git add -- <пути>` вместо
всей директории, пропуск проекта без prettier/конфига вместо сетевого `npx`. Во `frontend`
добавлены `prettier` в devDependencies, `.prettierrc` (как в backend) и скрипт `format`.
Покрытие: `tests/ops-scripts/run-tests.sh` (изоляция staged/unstaged, пути с пробелами,
падение форматтера, удалённые файлы, запуск из подкаталога) + мутации в `mutation-check.sh`.
Проверять активность хука отдельно: `git config core.hooksPath` пуст до `npm install`
в корне (`prepare: husky`) — наличие файла `.husky/pre-commit` ничего не гарантирует.

**Boundary.** Репозиторий new-kaufman-bot. Показатель `--diff-filter=ACM` важен именно здесь:
удалённые файлы prettier не принимает. Для репо с format-on-save в IDE хук можно упростить,
но `git add <директория>` остаётся запретным приёмом.

<a id="qodercli-slash-command-args-lost"></a>

## Аргументы slash-команды qodercli не доходят до модели

**Symptom.** Прогон `openspec-qoder.yml` на issue #3 и #4 доходит до шага агента, тратит
кредиты, а агент отвечает шаблонным вопросом первого шага: «What change do you want to work
on? Describe what you want to build or fix.» В `INPUT_PROMPT` лога при этом есть и имя чанжа,
и запреты, и полный тред issue. Заодно в `openspec/changes/` уходит имя `issue-4` вместо
осмысленного slug, а джоб остаётся зелёным.

**Root cause.** Промпт шага начинался со slash-команды (`/opsx:propose <имя> …`), и всё
полезное было в её аргументах. qodercli подставляет аргументы в `.md` команды только через
плейсхолдеры (`$ARGUMENTS`, `$ARGUMENTS[n]`, `$<цифра>`, `$<имя>`); сгенерированный OpenSpec
`propose.md` их не содержит. В свежем CLI (1.1.51) есть фолбэк — если после подстановки тело
не изменилось, а аргументы непустые, к нему дописывается `\n\nARGUMENTS: <args>`; на запиненном
`QODERCLI_VERSION: 0.1.18` (дефолт `QoderAI/qoder-action`) в живом логе аргументы до модели не
дошли, агент увидел только статичное тело команды. Поднять CLI нельзя без правки чужого экшена:
`run-qodercli.sh` форсит `-f stream-json`, а в 1.1.x `-f` — скрытая опция (публичный `-o`), плюс
README экшена прямо называет смену версии нежелательной.

**Fix.** Не начинать промпт со slash-команды: задача, имя чанжа, ограничения и контекст issue
пишутся телом сообщения, а сама команда подключается явной просьбой прочитать её файл по пути
(`.qoder/commands/opsx/propose.md`). Тогда весь вход ездит в одном канале, который работает на
любой версии CLI. slug чанжа транслитерировать из заголовка issue (`sed`-таблица в шаге
`Resolve change name`), откат на `issue-<N>` — только когда в заголовке нет ни транслитерируемых
букв, ни цифр. Потерю ввода делать красной: ответ агента вычитается из `output_file` и сверяется
с `LOST_INPUT_RE`, пустой вывод и шаблонный вопрос шага прояснения → `::error::` + `exit 1`
вместо «❓ нужен ответ хозяина» и зелёного прогона. Регресс покрыт в
`tests/openspec-qoder/run-tests.sh` (группы транслитерации, guard'ов propose/command и контракт
промпта) и убит мутациями в `mutation-check.sh`. Tripwire той же суии сверяет `LOST_INPUT_RE` с
дословной фразой из `.qoder/commands/opsx/propose.md`, поэтому переформулирование команды без
правки регулярки падает локально.

**Boundary.** Headless-вызовы `qodercli` через `QoderAI/qoder-action` в этом репозитории
(`-p`, stdin/аргументы не интерактивны). Если экшен перейдёт на версию CLI с `ARGUMENTS`-фолбэком,
контракт промпта (первая строка не `/…`) можно ослабить, но guard `LOST_INPUT_RE` оставлять:
он отличает сломанный пайплайн от легитимного вопроса хозяина.

---

<a id="actions-ls-remote-without-tracking-ref"></a>

## `ls-remote` видит ветку, а `checkout` с `origin/<ветка>` падает в клоне от actions/checkout

**Symptom.** Шаг воркфлоу `.github/workflows/openspec-qoder.yml`
(`Commit artifacts or publish questions`) на **повторном** прогоне issue падает с
`fatal: 'origin/openspec/<change>' is not a commit and a branch 'openspec/<change>' cannot be
created from it`, rc 128. Локальный контур `tests/openspec-qoder` при этом зелёный: там ветка
создаётся пушем из того же клона. Живое воспроизведение — run 46877731594 (issue #4), второй
прогон после того, как первый прогон ветку уже запушил, но упал на шаге PR.

**Root cause.** `actions/checkout@v4` делает `fetch-depth: 1` и ход на default-ветку, поэтому в
клоне есть только `refs/remotes/origin/main`. Проверка существования ветки через
`git ls-remote --heads origin` смотрит **в сеть** и ветку видит, а `git checkout -b BR origin/BR`
резолвит `origin/BR` **локально** — такого ref нет. Разрыв между «удалённо есть» и «локально
есть remote-tracking ref» невидим в тестах, где клон полный и пуш обновляет `refs/remotes/*`.

**Fix.** Между проверкой и checkout — явный fetch с refspec, и артефакты этого прогона
переносить через снапшот (они untracked, а на найденной ветке те же пути уже закоммичены,
поэтому checkout их не перенесёт, а `cp -a src dst` с существующим `dst` положит каталог
вложенно — `openspec/changes/x/x/…`):

```bash
if git ls-remote --exit-code --heads origin "$BR" >/dev/null 2>&1; then
  git fetch -q --no-tags origin "+refs/heads/$BR:refs/remotes/origin/$BR"
  git checkout -q -B "$BR" "refs/remotes/origin/$BR"
else
  git checkout -q -b "$BR"
fi
```

Отдельно зафиксирован исход «ветка есть, содержимое совпадает»: коммита нет, но `created=true`
обязательно выставляется, иначе шаги `Open proposal PR` и `Report on issue` пропустятся и issue
останется без PR при полностью зелёном джобе.

**Boundary.** Любой шаг GitHub Actions, который решает «ветка существует?» по `ls-remote`/API и
затем обращается к ней как к ref (`checkout`, `reset --hard`, `merge`). Не касается шаги, где
`actions/checkout` вызван с `fetch-depth: 0` и `ref` нужной ветки. Регресс покрыт кейсами
6.5/6.8/6.9 в `tests/openspec-qoder/run-tests.sh` (хелперы `origin_branch_at`,
`seed_branch_with_artifacts` заводят ветку в origin так, чтобы клон о ней не знал) и мутацией
«reuse ветки без fetch» в `tests/openspec-qoder/mutation-check.sh`.

---

<a id="headless-agent-inherits-interactive-confirmation-gate"></a>

## Headless-агент останавливается на подтверждении, которое opsx-команда просит у человека

**Symptom.** Комментарий `/qoder update текст в файле другой "Привет мир!"` в issue #4 дал
прогон без единого изменённого файла; в issue вывалился ❓-комментарий: «Предлагаю правки …
Подтвердите эти правки словом `да`». Хозяин уже сказал, что делать, — цикл потратил кредиты и
ничего не применил.

**Root cause.** `.qoder/commands/opsx/update.md` — интерактивная команда, и её шаг 5
буквально требует: «Write only after the user confirms» плюс guardrail «Confirm every edit with
the user before writing»; у `archive.md` — «Prompt user for confirmation to continue». Промпт
воркфлоу закрывал только **уточняющие вопросы** («Уточняющие вопросы не задавай, шаг прояснения
считается выполненным»), а это отдельный **гейт подтверждения правок**: модель честно показала
черновик и остановилась. Тот же класс ловушек держит ветка `Explicit OpenSpec request → stop
before writing and ask how to proceed` (про `openspec init` / `--store`).

**Fix / pattern.** В промпте каждого agent-шага объявлять пройденным **каждый** диалоговый шаг
команды, а не только прояснение: комментарий хозяина в issue — это и есть подтверждение
(`update`), мерж PR — решение хозяина (`archive`), репозиторий уже инициализирован (`init/store`).
Формулировка должна требовать запись в рабочее дерево, потому что коммитит не агент, а шаг
`Commit …`: «Применяй правки к файлам в рабочем дереве сразу, а перечень внесённого выведи
последним сообщением».

**Boundary.** Любой воркфлоу, который исполняет human-oriented скилл/команду в CI. Правка самих
`.qoder/commands/opsx/*.md` не вариант — их перезаписывает `openspec` CLI (см.
`qodercli-slash-command-args-lost`), поэтому гейт снимается только промптом. Tripwire в
`tests/openspec-qoder/run-tests.sh` проверяет, что названные в промпте заголовки шагов
(`Confirm and apply`, `Prompt user for confirmation to continue`, `ask how to proceed`) всё ещё
есть в файлах команд; мутация «prompt update снова просит подтверждение» в
`tests/openspec-qoder/mutation-check.sh` не даёт клаузуле молча исчезнуть.

---

<a id="whitelisted-git-add-drops-agent-output"></a>

## Whitelist путей в `git add` теряет результат агента, а прогон остаётся зелёным

**Symptom.** Живой `/qoder apply` в issue #4 (run 46894682705): джоб `success`, в issue —
❓ «изменений по `/qoder apply` нет», в PR — ни одного нового файла, хотя агент файл создал
(`hello-world.txt` в корне, видно по `Write` в логе шага агента).

**Root cause.** Шаг коммита брал фиксированный список:
`git add -A -- openspec backend frontend docs README.md` (он защищал от падения `git add` на
несуществующем pathspec). Маршрут `apply` меняет **код репозитория**, а не только `openspec/`:
всё вне списка остаётся untracked, `git diff --cached --quiet` говорит «изменений нет», и шаг
уходит в ветку вопроса. Класс ошибки — любой «прогноз путей», куда агент может положить результат.

**Fix / pattern.** Ставить всё дерево и полагаться на `.gitignore`:
`git add -A -- . ':(exclude)opwork'` — `.` существует всегда, падения на отсутствующем pathspec
нет; exclude-магия снимает сабмодуль (автоматизация не должна двигать gitlink). Проверить, что
шум сборки реально игнорируется: `git check-ignore -q backend/test-results/e2e-junit.xml
backend/node_modules frontend/dist backend/dist tmp/x`.

**Boundary.** Любой шаг, который коммитит то, что создал агент/генератор. Для `propose` список
оправдан — там результат заведомо в `openspec/changes/<change>/`, а лишние пути отрезали бы
случайные правки агента. Закреплено кейсом «новый файл вне openspec/ коммичится»
(`tests/openspec-qoder/run-tests.sh`) и мутацией «staging в command-джобе снова whitelist».

---

<a id="qodercli-empty-content-placeholder"></a>

## `(empty content)` от qodercli проходит как «агент задал вопрос»

**Symptom.** В issue публикуется ❓ «Агенту нужен ответ хозяина» с телом `(empty content)`;
ответить на это невозможно, прогон при этом зелёный.

**Root cause.** Когда финальное сообщение модели пустое, qodercli кладёт в `output_file`
assistant-сообщение с текстом-заглушкой `(empty content)`. Проверка вида
`[ -z "$qtext" ]` считает такой текст непустым, и дефект попадает в штатную ветку «вопрос
хозяину» вместо красной «ни изменений, ни вопросов».

**Fix / pattern.** Вырезать заглушку из извлечённого текста и тестировать пустоту по
оставшемуся содержимому, а не по длине строки:

```bash
qtext="$(jq -Rr '…' "$AGENT_OUT" 2>/dev/null | tail -c 60000 | grep -vE "$EMPTY_ANSWER_RE" || true)"
if [ -z "$(printf '%s' "$qtext" | tr -d '[:space:]')" ]; then … exit 1; fi
```

Регулярка — workflow-level `EMPTY_ANSWER_RE='^[[:space:]]*\(empty content\)[[:space:]]*$'`
(точное совпадение со всей строкой, чтобы не съесть настоящий многострочный вопрос).

**Boundary.** Любой парсинг `output_file`/stream-json из qodercli; заглушка относится к тексту
ответа, а не к коду возврата — CLI завершается `exit 0`. Проверяется кейсами «заглушка
(empty content) красит джоб» и «вопрос рядом с заглушкой — штатный исход» в
`tests/openspec-qoder/run-tests.sh`, плюс tripwire на `EMPTY_ANSWER_RE` и двумя мутациями.

---

<a id="skip-ci-marker-poisons-squash-merge"></a>

## `[skip ci]` в коммитах PR глушит пайплайны после squash-мержа

**Symptom.** PR смёржан в `main`, но ни `ci.yml`, ни маршрут `archive` не запустились: у
merge-коммита `8cf21a0` — 0 workflow runs и 0 check-suites (`gh api …/commits/<sha>/check-suites`).
Заголовок merge-коммита при этом маркера не содержит — он только в теле.

**Root cause.** GitHub Actions пропускает создание прогонов, если маркер `[skip ci]` встречается
в **сообщении коммита в любом месте** (заголовок или тело) либо в заголовке PR. Squash-мерж
собирает заголовки всех коммитов PR в тело merge-коммита, поэтому `[skip ci]` из бот-коммитов
`chore(openspec): update #4 [skip ci]` / `apply #4 [skip ci]` «прилетает» в `main` и выключает
и push-прогон, и событие `pull_request: closed`, на котором живёт архивирование чанжа. Тот же
маркер в архивном коммите leave-ит `main` без проверки после записи бота.

**Fix / pattern.** Не ставить `[skip ci]` в коммиты, которые могут попасть в squash-мерж, а
рекурсию гасить структурой триггеров: у `openspec-qoder.yml` нет push-триггера, `ci.yml`
слушает только `push: branches: [main]`, `openspec-qoder-tests.yml` в CI не запускается вовсе
(только `workflow_dispatch` — контур гоняется локально). Комментарий бота маршруты не
триггерит, потому что `github-actions[bot]` не проходит OWNER/ADMIN-гейт preflight.

```yaml
# вместо «безопасного» маркера — обычный заголовок
git commit -m "$ctype(openspec): $ROUTE #$ISSUE"
```

**Boundary.** Любой воркфлоу, где бот коммитит в ветку PR и где поведение завязано на событие
мержа; а также squash-мержи вручную, если в истории PR есть коммиты с маркером. Закреплено
статической проверкой «воркфлоу нигде не пишет `[skip ci]`» (по строкам `git commit -m`) и
ассертами на заголовки коммитов в origin-ветке и origin-`main`; мутации — «бот-коммит
update/apply снова с маркером», «архивный коммит снова с маркером», «коммит propose снова с
маркером».

---

<a id="squash-commit-title-comes-from-pr-title"></a>

## Заголовок squash-коммита в `main` берётся из заголовка PR, а не из коммита ветки

**Symptom.** Автоматизация коммитит в ветку `fix(openspec): propose …`, но в `main` после
squash-мержа читается `docs(openspec): propose sozdat-v-korne-tekstovyy-fayl (#5)`: тип из
коммита ветки потерялся, и новая возможность, багфикс и рефакторинг выглядят в истории одинаково.

**Root cause.** Squash-мерж собирает сообщение merge-коммита из **заголовка PR** (`title` +
« (#N)») и его тела; заголовки коммитов ветки уходят в тело (см.
`skip-ci-marker-poisons-squash-merge`). Значит единственный управляемый источник типа итогового
коммита — заголовок PR, который генерит воркфлоу.

**Fix / pattern.** Тип кладётся в заголовок PR (`--title "$ctype: $subject"`), а выбранное
значение фиксируется маркером в теле PR (`OpenSpec-Commit-Type: fix`), чтобы `update`/`apply`
переиспользовали его, а не решали заново — иначе заголовок PR и коммиты ветки разъехались бы по
разным прогонам. Сам тип берётся из машиночитаемой строки ответа агента
(`COMMIT-TYPE: <тип>`) и обязательно сверяется с allowlist: ответ LLM — недокументированный
ввод, и произвольный текст в git-истории недопустим, поэтому вне списка работает
`COMMIT_TYPE_FALLBACK: feat`.

```bash
ctype="$(commit_type)"                       # строка агента → COMMIT_TYPES → иначе фолбэк
gh pr create --title "$ctype: $subject" --body-file "$body_file"
```

**Boundary.** Любой воркфлоу с squash-мержем и автоматическим созданием PR; при merge-commit или
rebase-мерже наоборот важны заголовки коммитов ветки. Закреплено группами «тип коммита из ответа
агента», «Open proposal PR», разбором маркера в `Resolve linked proposal PR`, заголовком коммита
в `Commit changes or publish questions` и семью мутациями.

---

<a id="pipefail-grep-q-false-fail-on-long-input"></a>

## `printf | grep -q` под `pipefail` даёт ложный фейл на длинном входе

**Symptom.** Ассерт «подстрока есть в тексте» падает без всякого изменения проверяемого файла:
один прогон суиты `PASS: 301, FAIL: 0`, следующий — те же проверки краснеют. Плавают именно
проверки больших текстов (весь YAML воркфлоу, длинный тред комментариев).

**Root cause.** `grep -q` выходит на первом совпадении и закрывает pipe, `printf` получает
SIGPIPE и завершается с rc 141. При `set -o pipefail` rc пайплайна берётся из последнего
ненулевого процесса, поэтому успешный поиск превращается в ошибку. Окно гонки зависит от
размера входа, буферизации и загрузки машины — отсюда нестабильность.

**Fix / pattern.** Искать подстроку средствами самой оболочки либо передавать текст не через
pipe:

```bash
# было: плавающий фейл при pipefail
printf '%s' "$text" | grep -qF -- "$needle"
# стало: без процесса-приёмника (herestring — временный файл, а не pipe)
[[ "$text" == *"$needle"* ]]
grep -qF -- "$needle" <<<"$text"
```

**Boundary.** Любой bash-контур с `set -o pipefail`, где `grep -q`/`head` читают из pipe
(харнесс `tests/openspec-qoder`, скрипты CI). Закреплено самопроверкой харнесса «assert_contains
на 200 КБ не даёт ложных фейлов» и негативным контролем «по-прежнему ловит отсутствие
подстроки», чтобы исправление не превратило ассерт в молчуна.

---

<a id="skip-ci-marker-in-own-commit-message"></a>

## Цитата `[skip ci]` в сообщении собственного коммита глушит его же push-пайплайны

**Symptom.** Пуш `93d3b0c3` в `main` — правки ровно тех путей, что фильтрует
`openspec-qoder-tests.yml`, — не создал ни одного прогона: у `ci.yml` и «Workflow Tests» на
этом SHA ноль runs. При этом issue_comment/issues-прогоны автоматизации на том же SHA
отработали штатно, и выглядело это как «CI сломался только частично».

**Root cause.** GitHub подавляет создание push/PR-прогонов, если маркер `[skip ci]` (как и
`[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]`) встречается в **сообщении коммита в
любом месте** — заголовок или тело. Проверка строковая: бэктики, кавычки и «это просто цитата в
объяснении» не имеют значения. В сообщении `fix(workflows): remove [skip ci] to enable
squash-merge triggers` маркер был процитирован пять раз в буллетах тела — и пайплайны молча не
созданы. События `issues`/`issue_comment` маркером не глушатся, поэтому автоматизация
продолжила работать (та же механика, что у бот-коммитов в
`skip-ci-marker-poisons-squash-merge`, только источник — ручной коммит хозяина).

**Fix / pattern.** В сообщении коммита маркер не называть вовсе: в объяснении писать
«skip-ci-маркер» словами, без скобок. Пуш, уже попавший под подавление, разблокируется новым
SHA — история при этом не переписывается:

```bash
git commit --allow-empty -m "ci: запуск пайплайнов после коммита, чьё сообщение содержало skip-ci-маркер"
git push origin main
```

Альтернативы: `workflow_dispatch` (у обоих воркфлоу триггер есть) или `--amend` + force-push
(маркер уходит, прогоны создаются) — но переписывание `main` небезопасно, когда на нём уже
висят PR, поэтому предпочтителен пустой коммит.

**Boundary.** Любой репозиторий с push/PR-триггерами. Подавление делает сервер GitHub, поэтому
репозиторийная суита его не воспроизводит: правило держится на стороне сообщения коммита —
место ему в скилле коммитов (`git-onboarding-commit`, антипаттерн) и, если нужна принудительная
защита, в husky-хуке `commit-msg`, который отклоняет сообщения с маркером.

<a id="gate-checks-artifact-author-not-actor"></a>

## Гейт, проверяющий автора артефакта, ломается на бот-акторах: проверяй актора действия

**Symptom.** Мерж бот-PR хозяином прошёл (PR #7, `merged=true`, тело содержит
`OpenSpec-Change: zameni-soderzhimoe`), но архив чанжа не выполнился: `pull_request: closed`-прогон
успешен за 8 секунд, в логе `Resolved route: '<none>' — PR not merged by owner or lacks change
marker (merged=true, assoc=CONTRIBUTOR)`. Локальная суита при этом зелёная.

**Root cause.** Гейт архива проверял **автора** PR (`author_association` + `user.login`), а в
штатном потоке PR создаёт `github-actions[bot]` (`GITHUB_TOKEN`), у которого permission=none и
assoc=CONTRIBUTOR. Решение о судьбе артефакта принимает не его автор, а **актор действия** —
тот, кто смёржил (`merged_by`); у `merged_by` поля `author_association` нет вообще, роль берётся
через API (`repos/*/collaborators/<login>/permission`).

**Fix / pattern.** В гейтах действий по событию проверять актора этого действия, а не автора
артефакта: merged PR → `merged_by.login`, закоммиченный ревью → approver, а не author. Для
фиксированной роли через API в тестах фиксировать `role.txt`: иначе роль, оставшаяся от
предыдущего кейса (`set_role 404`), валит позитивные кейсы по ложной причине.

**Boundary.** Любой воркфлоу с событием завершения (merge/approve/close), где артефакт создаёт
бот, а решение принимает человек. Суита не поймала бы это без кейса «бот-автор + хозяин-мёржер» —
тестовые фикстуры молча задавали автора-хозяина, повторяя ошибку предположения.

<a id="pr-existence-checks-must-filter-open-state"></a>

## Проверки «PR уже есть» и «ссылка на PR» обязаны фильтровать `state=open`: смёрженные PR — это прошлые циклы

**Symptom.** Повторный propose по issue #9 (`pomenyay-soderzhimoe` — чанж уже архивировался
через другой issue) отработал зелёно: артефакты закоммичены и запушены в ветку, но вместо
нового PR в issue улетела ссылка на **смёрженный** PR #11. Джоба без ошибок, новый PR не открыт.

**Root cause.** Два места искали PR по head-ветке без фильтра состояния: guard шага
«Open proposal PR» (`gh pr list --state all` — «PR уже есть, не плодим дубликаты») и отчёт
(`gh pr view <ветка>` — позиционный поиск возвращает последний PR ветки, включая влитые).
Ветка не удаляется после мержа, поэтому для повторного цикла того же слага оба находили
закрытый PR прошлого цикла: guard отказывался создавать, отчёт ссылался на мёртвый номер.

**Fix / pattern.** Любая проверка «существует ли PR для работы» обязана фильтровать
`state=open`: `gh pr list --head <ветка> --state open`. Смёрженные/закрытые PR — история
прошлых циклов, а не «существующий PR» текущего. В отчётах при пустом ответе — warning
и имя ветки вместо ссылки, шаг остаётся зелёным.

**Boundary.** Любая автоматизация, где ветка переживает мерж и один слаг чанжа может
переиспользоваться в новом цикле (повторная задача по тому же объекту). Тест-фикстуры
по умолчанию создавали только открытые PR — регресс ловится кейсом «по ветке только
merged PR».

<a id="tuna-dev-tunnel"></a>

## Dev-туннель tuna: адрес приходит только в stderr, а непустой `TELEGRAM_WEBHOOK_BASE_URL` его глушит

**Symptom.** После `npm run start:dev` в логах backend нет адреса туннеля, в
`pm2 logs` мелькает `Dev tunnel did not become ready within 15000ms; skipping dev
tunnel`, Telegram-мост молчит в обе стороны, а сохранённый в мессенджере адрес
`tuna`-хоста отвечает 404 «Туннель не найден».

**Root cause.** Две независимые ловушки:

- tuna CLI пишет весь баннер — включая
  `level=info msg="Forwarding https://<host>.a.2na.am -> 127.0.0.1:4200"` — в
  **stderr**, stdout остаётся пустым. Парсер, который ждёт URL в stdout, никогда
  его не находит, таймаут глушит подъём, а туннель убивается.
- непустой `TELEGRAM_WEBHOOK_BASE_URL` приоритетнее dev-туннеля, а tuna выдаёт
  **новый хост на каждый старт процесса**. Значение, переписанное в `.env` руками,
  протухает при первом же рестарте: `setWebhook` регистрирует мёртвый адрес,
  Telegram не шлёт апдейты, привязка `telegramChatId` не появляется — оба
  направления моста мертвы от одной причины.

**Fix / pattern.** `DevTunnelService` режет вывод обоих потоков на строки и берёт
только `https://`-URL с туннельным суффиксом (`.tuna.am`, `.2na.am`); строки
`level=error|warn|fatal` и служебные хосты (`api.tuna.am` — он делит суффикс с
туннельными именами) пропускаются, иначе ошибка логина выдалась бы за адрес туннеля.
После получения адреса потоки `resume()`-ятся (не `destroy()` — иначе tuna ловит
EPIPE на остатке баннера).

В dev `TELEGRAM_WEBHOOK_BASE_URL` держат **пустым**, а адрес берут из вывода
`npm run start:dev` (строка `Tunnel: …`, `scripts/dev-tunnel-access.sh`) или из
логов: тот же `getBaseUrl()` печатает `Public base URL: … [источник]`,
`Dev tunnel forwards: … -> http://127.0.0.1:<port>` и
`Telegram webhook URL: …/api/telegram/webhook/<botId>`.
Непустое значение теперь само видно в логах с пометкой источника — это и есть
диагноз «туннель перебит ручным base». Консольный вывод исключает адрес прошлого
процесса по снимку `tuna tunnel list`, снятому до `pm2 start`: показывать его —
значит отправить разработчика на мёртвый сайт.

**Boundary.** Режим `NODE_ENV=development` с автоматическим туннелем из change
`sdelat-tak-chtoby-https-tuna-am-v-rezhime-razrabotki-zapuska`; в prod
`TELEGRAM_WEBHOOK_BASE_URL` обязателен и туннель не поднимается. Побочный эффект
общий для любого управления дочерним процессом из `nest start --watch`: осиротевший
`tuna http` переживает рестарт и держит мёртвый хост (`pgrep -af "tuna http"`).

<a id="ngmodel-disabled-microtask"></a>

## NgModel откладывает `[disabled]` в микротаск — синхронные DOM-ассерты читают устаревшее состояние

**Symptom.** Компонентный тест: поле с `ngModel` и биндингом
`[disabled]="…"`; после `fixture.detectChanges()`
`expect(input.disabled).toBe(true)` получает `false` (или наоборот), хотя
`ng-reflect-is-disabled="true"` уже стоит, а компонентная логика (например
`isTelegramViewSelected()`) возвращает правильное значение.

**Root cause.** `NgModel` перехватывает биндинг `[disabled]` на себя
(input-алиас `isDisabled` в `@angular/forms`) и откладывает
`control.disable()/enable()` в **микротаск** (`resolvedPromise.then(…)`).
Нативный атрибут обновляется только после микротаска через
ControlValueAccessor (`setDisabledState`), поэтому синхронный ассерт видит
устаревший DOM. Комбинация «`ng-reflect-*`-атрибут стоит, нативного
атрибута нет» — маркер именно этой ловушки: директива биндинг съела, до
DOM он ещё не доехал.

**Fix / pattern.** Тест в `fakeAsync`: после `detectChanges()` —
`tick()`, и только потом DOM-ассерты. Пример: «disables sending in a
Telegram view…» в
[`frontend/src/app/domain/chat/chat.component.spec.ts`](../frontend/src/app/domain/chat/chat.component.spec.ts)
(change `add-chat-sidebar-bot-views`).

**Boundary.** Template-driven формы (`ngModel`). Реактивные формы
(`FormControl.disable()` вызван кодом) применяют состояние синхронно —
`tick` не нужен.
