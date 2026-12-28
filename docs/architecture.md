# Архитектура

Проектный документ, описывающий топологию NestJS-бэкенда, Angular-фронтенда,
контракт API и подсистему плагинов бота. Каждое утверждение проверяется по
коду — файлы-первоисточники перечислены в конце раздела.

Связанные правила, записанные как skills (обязательны к исполнению):

- [`.agents/skills/backend-module-topology/SKILL.md`](../.agents/skills/backend-module-topology/SKILL.md) —
  ровно один `AppModule`, обёрточные `PrismaModule` / `SeedModule` slated for removal.
- [`.agents/skills/service-layer-split/SKILL.md`](../.agents/skills/service-layer-split/SKILL.md) —
  entity-CRUD-сервисы vs. use-case-сервисы.
- [`.agents/skills/controller-dto-swagger/SKILL.md`](../.agents/skills/controller-dto-swagger/SKILL.md) —
  каждый handler — DTO + Swagger-декораторы.
- [`.agents/skills/prisma-migrations-only/SKILL.md`](../.agents/skills/prisma-migrations-only/SKILL.md) —
  только через `prisma migrate`.

## 1. Топология NestJS-бэкенда

**Ровно один модуль** — `AppModule` в [`backend/src/app.module.ts`](../backend/src/app.module.ts).
Всё остальное — провайдеры, контроллеры или сторонние `imports`.

```ts
@Module({
  imports: [
    ObserveModule.forRoot({
      /* … */
    }),
    PrismaModule, // legacy shim, slated for removal — см. BACKLOG.md #3
    SeedModule, // legacy shim, slated for removal — см. BACKLOG.md #3
    ...(isProd
      ? [
          ServeStaticModule.forRoot({
            rootPath: join(import.meta.dirname, '..', 'client', 'browser'),
            exclude: ['/api/{*path}', '/swagger/{*path}'],
          }),
        ]
      : []),
  ],
  controllers: [TimeController, HealthController, AuthController, ApiKeysController, AdminUsersController, AdminUserTargetController, ChatController, MockBotController, ButtonPresetsController, TelegramBotsController, TelegramLaunchController, TelegramWebhookController, TaxiCatalogController, TaxiOrdersController, TaxiPriceMatrixController, TaxiPricingController],
  providers: [
    ApiKeysService,
    AuthService,
    ButtonPresetsService,
    ChatEventsService,
    ChatService,
    MessageChannelService,
    MockBotService,
    UsersService,
    TelegramBotsService,
    TelegramBindingService,
    TelegramBridgeService,
    TelegramWebhookService,
    {
      provide: BOT_WEBHOOK_SYNC_PORT,
      useExisting: TelegramWebhookService, // crud→domain inversion port (D2)
    },
    TaxiCarAssignmentService,
    TaxiCarsService,
    TaxiCitiesService,
    TaxiDynamicOptionsService,
    TaxiDynamicStepsService,
    TaxiDriversService,
    TaxiExtraServicesService,
    TaxiOrdersService,
    TaxiPriceMatrixService,
    TaxiPricingService,
    BotPluginsService,
    PingPongPlugin,
    TimePlugin,
    SettingsPlugin,
    TaxiPlugin,
    {
      provide: BOT_PLUGINS,
      useFactory: (pingPong, time, settings, taxi) => [pingPong, time, settings, taxi],
      inject: [PingPongPlugin, TimePlugin, SettingsPlugin, TaxiPlugin], // order == dispatch priority
    },
  ],
})
export class AppModule {}
```

Ключевые ограничения:

- **Нельзя** плодить `@Module` в `backend/src/<feature>/`; новый сервис — это
  класс в `crud/services/` или `domain/services/` + строка в `providers[]`.
- **Нельзя** регистрировать несколько `useClass` провайдеров одного токена —
  Nest хранит одну привязку на токен, и «массив стратегии» получается только
  через `useFactory` + `inject` (см. [pitfalls.md](pitfalls.md#nest-multi-provider)).
- **Только** `ObserveModule`, `PrismaModule` (shim), `SeedModule` (shim) и
  `ServeStaticModule` (prod) присутствуют в `imports[]`; новых wrapper-модулей
  не заводим.

### 1.1. Карта зон: `crud/` и `domain/`

Код бэкенда разложен на две зоны (design D1) поверх общей инфраструктуры в
корне `src/` (`guards/`, `prisma/`, `constants/`, `utils/`, `interfaces/`,
`schemas/`, `errors/`, `seed/`, `app.module.ts`, `main.ts`):

- **`src/crud/`** — типовой entity-CRUD: `controllers/` (admin-users,
  api-keys, button-presets, taxi-catalog, taxi-price-matrix, telegram-bots),
  `services/`, `dto/`; здесь же живут общие для обеих зон контракты
  `error.dto.ts` (ApiErrorDto) и `keyboard.dto.ts`.
- **`src/domain/`** — логика и use-cases: `controllers/` (auth, chat, health,
  mock-bot, taxi-orders, taxi-pricing, telegram-launch, telegram-webhook,
  time, admin-user-target), `services/`, `dto/`, `interfaces/`, `plugins/`
  (папка на плагин; диспетчер `bot-plugins.service.ts` и контракт — в корне).

Правило зависимостей: **crud → domain запрещено, domain → crud разрешён**.
Связки, конфликтовавшие с правилом, сняты так:

- `TAXI_CAR_BUSY_STATUSES` живёт в инфраструктуре
  [`src/constants/taxi.constants.ts`](../backend/src/constants/taxi.constants.ts),
  а не в доменном сервисе назначения.
- Доменная операция `PUT /api/v1/admin/users/:id/telegram-target` — в
  отдельном доменном контроллере `AdminUserTargetController` (тот же префикс
  `admin/users`, guard-конверт и прежний `operationId`; user-CRUD остаётся в
  crud-контроллере).
- Маршрут `POST /api/v1/taxi/price-matrix/auto-calc` — в доменном
  `TaxiPricingController` на том же префиксе (см. раздел 2); crud-контроллер
  матрицы держит только GET/PUT.
- Fire-and-forget вебхук-синхронизация crud-контроллера ботов идёт через порт
  [`src/interfaces/bot-webhook-port.interface.ts`](../backend/src/interfaces/bot-webhook-port.interface.ts)
  (`BotWebhookSyncPort`); реализация — доменный `TelegramWebhookService`,
  привязка `useExisting` в AppModule.
- `operationId` переехавших операций зафиксирован явно (`@ApiOperation({
operationId })` со старым значением), поэтому сгенерированный SDK и e2e-спеки
  не меняются.

## 2. Слой сервисов

Два вида сервисов, не смешиваются (полное правило —
[`service-layer-split`](../.agents/skills/service-layer-split/SKILL.md)):

| Вид                  | Примеры                                                                                                                                                              | Ответственность                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **Entity-CRUD**      | `UsersService`, `ApiKeysService`, `ButtonPresetsService`, `TelegramBotsService`, `TaxiCatalogService`, `TaxiPriceMatrixService`                                      | list/get/update/remove одного Prisma-без фоновой композиции |
| **Use-case**         | `AuthService`, `ChatService`, `MockBotService`, `BotPluginsService`, `TelegramBindingService`, `TaxiPricingService`, `TaxiOrdersService`, `TaxiCarAssignmentService` | Мультисетевой сценарий: compose + side effects + валидация  |
| **Инфраструктурный** | `ChatEventsService`, `PrismaService`, `SeedService`, `TelegramWebhookService`, `TelegramBridgeService`, `MessageChannelService`                                      | Шины, драйверы, bootstrap                                   |

Конкретные примеры:

- `AuthService.register` валидирует email/пароль, создаёт `User` и **первый
  `ApiKey`** — use-case, а не CRUD.
- `AuthService.profile` собирает `User` + `ApiKey` из `ApiKeyGuard`.
- `AuthService.updateProfile` + `normalizeTimezone` — IANA-валидация через
  `Intl.DateTimeFormat`; `normalizeLanguage` (`utils/language.ts`) — проверка
  `language` против поддерживаемого набора, `BadRequestException` иначе.
- `MockBotService.replyAsBot(userId, content?, buttons?, operatorEmail)` —
  use-case: находит диалог, резолвит доставку через `MessageChannelService`,
  пишет `Message(BOT)` со снимком `channel`/`botName`/`operatorEmail` и
  публикует событие.
- `ChatService.sendMessage` — use-case с транзакцией (message + outbox).
- `ChatService.submitButtonCallback` — use-case: пишет `Message(BUTTON)` и
  `BotPluginTask` одной транзакцией (общий хелпер `createMessageWithTask`),
  затем синхронно диспатчит нажатие плагинам с `kind=BUTTON`. Эхо нажатия по
  прежнему скрыто из user-history и SSE пользователя.
- `ButtonPresetsService` — owner-scope CRUD с проверкой `ownerId`.
- `MessageChannelService.resolveDelivery(owner)` — read-only резолвер доставки:
  повторяет гейт исходящего моста (`telegramBotId` + `telegramChatId` +
  `bot.isActive`) и возвращает снимок `{ channel, botName }`; единая точка
  решения для `MockBotService.replyAsBot` и `BotPluginsService.dispatchAndReply`.
- `TaxiCatalogService` — entity-CRUD справочников такси (города, услуги,
  слоты, пассажиры, водители + машины) с валидацией в сервисе: уникальность
  имени/`HH:MM`/`count` → 409; город с подтверждёнными заказами не удаляется
  (400), черновики сбрасываются транзакционно; машина или водитель с заказом
  в `NEW`/`CONFIRMED` удалению не подлежат.
- `TaxiPriceMatrixService` (crud) — чтение/запись матрицы цен:
  `setPairPrice` upsert с нормализацией пары (`fromCityId < toCityId`,
  симметрия по построению — design D6), `pairPrice` — чтение цены для
  визарда; хелперы `requirePrice`/`normalizePair` экспортируются для
  доменного переиспользования.
- `TaxiPricingService` (domain) — use-case авторасчёта `autoCalc(price)` по
  километражу городов (design D5); маршрут — доменный
  `TaxiPricingController` на том же префиксе `taxi/price-matrix` с прежним
  `operationId`.
- `TaxiCarAssignmentService.findFreeCar` — use-case подбора машины (design
  D11): активность машины и водителя, `seats >= passengerCount` (фильтр
  опускается, когда живого ответа системного шага «Количество человек» нет —
  D5), точное совпадение `color` из шага с флагом `affectsCarMatching`
  (машина без цвета не совпадает никогда), покрытие всех запрошенных
  `isCarFeature`-услуг, «свободна» = нет заказа в `NEW`/`CONFIRMED`, best-fit
  (минимум достаточных мест, ничья — по времени создания); работает и внутри
  транзакции вызывающего (подтверждение визарда).
- `TaxiOrdersService` — список заказов для админки (дефолтный фильтр
  `NEW`+`CONFIRMED`, `DRAFT`-черновики визарда не отдаются, опциональный
  `?status=`) и смена статуса `PATCH`-ом с валидацией enum.

## 3. URL-контракт и версионирование

Bootstrap в [`backend/src/main.ts`](../backend/src/main.ts):

```ts
app.setGlobalPrefix('api');
app.enableVersioning({
  type: VersioningType.URI,
  prefix: 'v',
  defaultVersion: API_VERSION_V1, // '1'
});
SwaggerModule.setup('swagger', app, document);
await app.listen(process.env.PORT ?? 3000);
```

- Константа `API_VERSION_V1 = '1'` живёт в
  [`backend/src/api-version.ts`](../backend/src/api-version.ts);
  контроллеры без `@Controller({ version })` автоматически получают `/api/v1/...`.
- Breaking change → новая версия (`version: '2'`) в конкретном контроллере.
- `VERSION_NEUTRAL` используется, если эндпоинт не версионируется (в
  `@nestjs/core` 12 в `VersioningOptions` нет `exclude`).
- Swagger UI регистрируется **без префикса** — `/swagger`; `swagger.json`
  пишется в cwd бэкенда при старте.

Итоговые маршруты:

| Префикс                                                                        | Что                                                           |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `/api/v1/time`, `/api/v1/time/stream`                                          | SSE серверного времени (публичный)                            |
| `/api/v1/health`                                                               | Health-check (публичный)                                      |
| `/api/v1/auth/register`, `/auth/login`                                         | Публичные точки входа                                         |
| `/api/v1/auth/telegram`, `/auth/telegram/sessions*`                            | Публичный вход через Telegram (конфигурация, сессия, опрос)   |
| `/api/v1/auth/me`, `PATCH /auth/me`                                            | Профиль по `x-api-key`                                        |
| `/api/v1/api-keys*`                                                            | CRUD ключей владельца                                         |
| `/api/v1/admin/users*`                                                         | Админ-эндпоинты под `AdminGuard`                              |
| `/api/v1/chat/messages`, `chat/stream`                                         | Web-chat: история, отправка, SSE                              |
| `/api/v1/chat/button-callbacks`                                                | Нажатие inline-кнопки (без эха, плагины-opt-in)               |
| `/api/v1/mock-bot/*`                                                           | Консоль оператора (списки, reply, стрим)                      |
| `/api/v1/mock-bot/presets*`                                                    | CRUD button-presets с owner-scope                             |
| `/api/v1/telegram/bots*`                                                       | CRUD Telegram-ботов с owner-scope                             |
| `/api/v1/admin/users/:id/telegram-target`                                      | Назначение/сброс цели транспорта (ADMIN)                      |
| `/api/v1/telegram/launch`                                                      | Deep-link привязки из «Профиля» (AUTH, возвращает url+token)  |
| `/api/telegram/webhook/:botId`                                                 | Публичный приём Telegram-обновлений (VERSION_NEUTRAL)         |
| `/swagger`                                                                     | Swagger UI (без `/api/v1`)                                    |
| `/api/v1/taxi/cities`, `taxi/services`, `taxi/dynamic-steps*`, `taxi/drivers*` | Справочники такси, шаги визарда и водители с машинами (ADMIN) |
| `/api/v1/taxi/price-matrix*`                                                   | Матрица цен: чтение, пара, авторасчёт (ADMIN)                 |
| `/api/v1/taxi/orders*`                                                         | Заказы такси: список (`?status=`) и смена статуса (ADMIN)     |

**Прокси фронта.** `frontend/proxy.conf.json` перенаправляет `/api` на
`http://localhost:3000`; базовый URL хранится в
[`frontend/src/app/domain/dashboard/dashboard.service.ts`](../frontend/src/app/domain/dashboard/dashboard.service.ts)
как `API_V1 = '/api/v1'` и прокидывается в `HttpClient` / `EventSource`.
Абсолютный `http://localhost:3000/...` во фронтенде **запрещён** — он ломает
прод, где SPA живёт на том же порту, что и API.

## 4. Prod-раздача фронтенда (ServeStatic)

`backend/src/app.module.ts` подключает `ServeStaticModule.forRoot` **только
при `NODE_ENV === 'production'`**:

```ts
const isProd = process.env.NODE_ENV === 'production';
```

- В dev (`npm run start:dev`) ServeStatic **не подключается** — GET `/`
  возвращает 404 от Nest; фронт живёт на `ng serve` с портом `:4200` и
  проксирует `/api` на `:3000`.
- В prod (`npm run start:prod` → `NODE_ENV=production node --env-file .env
dist/main.js`) один порт `:3000` обслуживает и Angular-статик, и `/api/*`, и
  `/swagger`.
- `rootPath = join(import.meta.dirname, '..', 'client', 'browser')` — Angular
  `outputPath` в [`frontend/angular.json`](../frontend/angular.json)
  настроен на `../backend/client`, поэтому сборка попадает в
  `backend/client/browser/`. Папка `backend/client/` в gitignore.
- **Обязателен** `exclude: ['/api/{*path}', '/swagger/{*path}']` — static
  middleware регистрируется **до** Nest-роутера, wildcard-fallback иначе
  перехватывал бы GET-запросы к API и Swagger. Паттерны сверены с
  `isRouteExcluded` из `@nestjs/serve-static`; запись вида `/swagger/{*path}`
  **не** покрывает точный `/swagger` и `/swagger/` — при необходимости их
  добавляют отдельными строками.
- `fallthrough` явно не задаётся — SPA-fallback остаётся включённым (в
  справочном `opwork` он выключен через `fallthrough: false` и ломает
  глубокие ссылки).
- `start-prod.sh` собирает Angular и Nest и поднимает PM2; e2e Playwright
  против прод-стека идут на `http://localhost:3000`, и **только** при
  `NODE_ENV=production`.

## 5. Контракт API и SDK

Схема генерации (см. также [`testing.md`](testing.md)):

```
DTO-классы с @ApiProperty/@ApiHeader (controller-dto-swagger skill)
    │
    ▼
Nest + SwaggerModule.createDocument
    │
    ▼
backend/swagger.json        (пишется main.ts при старте)
    │
    ▼
@hey-api/openapi-ts (backend/openapi-ts.config.ts)
    │
    ▼
backend/test/generated/client   (SDK, в VCS)
    │
    ▼
e2e-тесты (ActivityHelper поверх SDK)
```

- `plugins: ['@hey-api/client-fetch', '@hey-api/typescript', { name:
'@hey-api/sdk', operations: { strategy: 'single' } }]`.
- `client-fetch` поддерживает SSE: `client.sse.get({ url, signal })` →
  `{ stream: AsyncGenerator }`, где `data:`-поле парсится как JSON.
- Аннотации влияют на SDK:
  - `@ApiHeader({ required: true })` на guard-эндпоинтах ломает вызовы SDK
    с уже выставленным заголовком → в проекте используется `required: false`.
  - `@ApiQuery({ type: String })` обязателен, иначе схема даёт `schema: {}` и
    query в SDK получается `unknown`.
  - `@ApiUnauthorizedResponse({ type: ErrorDto })` иначе типизирует error как
    `unknown`.
- Сгенерированный SDK **в VCS** — тесты идут без предварительной генерации,
  но `.prettierignore` должен его исключать.

## 6. Модель данных (Prisma)

Схема в [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma).
Только через `prisma migrate` (см.
[`prisma-migrations-only`](../.agents/skills/prisma-migrations-only/SKILL.md)).

| Модель                 | Назначение                                                                                                                                                                                                                                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `User`                 | `email` unique, `password` (scrypt-hex), `role` enum, `isActive`, **`timezone`** (IANA или null → UTC), **`language`** (enum `en`/`ru`, default `en`)                                                                                                                                                                               |
| `ApiKey`               | `key` unique, `name`, `isActive`, `expiresAt?`, FK → `User` (`onDelete: Cascade`)                                                                                                                                                                                                                                                   |
| `Conversation`         | `userId` unique — один диалог на пользователя, FK → `User` (`onDelete: Cascade`)                                                                                                                                                                                                                                                    |
| `Message`              | `conversationId`, `senderRole` (`USER`/`BOT`), `kind` (`TEXT`/`BUTTON`), `content`, **`buttons: Json?`**, **снимок канала `channel`/`botName`/`operatorEmail`**, `readAt?`                                                                                                                                                          |
| `BotPluginTask`        | Outbox-строка: `messageId` unique, `status` enum `PENDING`/`PROCESSING`/`DONE`, индекс `[status, updatedAt]`                                                                                                                                                                                                                        |
| `ButtonPreset`         | `ownerId` FK, `name`, `buttons: Json` — набор inline-кнопок, принадлежащий ADMIN-пользователю                                                                                                                                                                                                                                       |
| `TelegramBot`          | `ownerId` FK → User (`onDelete: Cascade`), `name`, `botToken`, `botUsername?`, `isActive`, **`pluginType`** (`CHAT`/`AUTH`/`MIXED`, default `CHAT`), **`isLoginActive`** (default `false`, индекс — не более одного активного для входа бота в системе), `webhookSecret` (cuid), `settings: Json?` — Telegram-бот оператора         |
| `TelegramLoginSession` | `hash` unique (SHA-256 дайджест сырого одноразового хэша), FK → бот (`onDelete: Cascade`), `status` (`PENDING`/`CONFIRMED`/`CONSUMED`; `EXPIRED` вычисляется по `expiresAt`), `expiresAt`, `userId?`, `apiKeyId?` (`SetNull`), `confirmedAt?`, `consumedAt?` — браузерная сессия входа через Telegram                               |
| `TelegramAuthIdentity` | `telegramUserId` unique, FK → `User` (`onDelete: Cascade`), индекс по `userId` — связь Telegram-аккаунта с пользователем сайта                                                                                                                                                                                                      |
| `TelegramBindingToken` | `token` unique (крипто-случайный), `userId`, `telegramBotId`, `expiresAt`, `usedAt?` — одноразовый токен привязки chat                                                                                                                                                                                                              |
| `TaxiCity`             | Город маршрута: `name` unique, **`distanceKm`** (километраж от первой точки — вход авторасчёта цен, D5), `isActive`, `sortOrder`                                                                                                                                                                                                    |
| `TaxiExtraService`     | Доп. услуга визарда: `name` unique, `surcharge`, **`isCarFeature`** — услуга-возможность машины (m-n `TaxiCar.features`); не-возможности подбор машины не ограничивают                                                                                                                                                              |
| `TaxiCityPrice`        | Цена unordered-пары городов, нормализованная (`fromCityId < toCityId`) — симметрична по построению (D6); cascade по обоим городам                                                                                                                                                                                                   |
| `TaxiDynamicStep`      | Шаг визарда: `title`, `affectsCarMatching` (булев — влияет ли выбор варианта на автоподбор), `isActive`, `sortOrder`, `systemKey` (`'SLOT'`/`'PAX'`/null — защищённые системные шаги, DELETE → 409)                                                                                                                                 |
| `TaxiDynamicOption`    | Вариант шага: `label`, `value` (число пассажиров — обязательное положительное только на PAX), `isActive`, `sortOrder`, FK → шаг (`Cascade`)                                                                                                                                                                                         |
| `TaxiDriver`           | Водитель: `fullName`, `phone`, `isActive`; удаление каскадно сносит машины                                                                                                                                                                                                                                                          |
| `TaxiCar`              | Машина: `plate` unique, **`seats`** (обязательная вместимость для подбора, D11), `features` m-n → `isCarFeature`-услуги, cascade по водителю                                                                                                                                                                                        |
| `TaxiOrder`            | Заказ такси и строка-автомат визарда: `status` (enum `DRAFT`/`NEW`/`CONFIRMED`/`COMPLETED`/`CANCELLED`), `draftStep`, `serviceIds`, **`dynamicChoices: Json?`** (ответы динамических шагов), `priceBase`/`priceTotal`, снимки (`fromCityName`/`toCityName`/`departureSlotLabel`/`serviceSnapshot`/`carSnapshot`), `carId` (SetNull) |

Ключевые semantics:

- **`Message.buttons` — это снимок**. Когда оператор прикладывает пресет к
  reply, сервер копирует `buttons` из пресета в `Message`. Изменение или
  удаление пресета **не переписывает** уже отправленные сообщения
  (Telegram-like).
- **`Message.channel` — канальный снимок**. У `USER`-сообщения `channel` —
  это **источник** (`WEB` — веб-чат, `TELEGRAM` — привязанный Telegram-чат), у
  `BOT`-сообщения — **доставка** (куда ответ реально ушёл на момент записи).
  `botName` фиксирует имя Telegram-бота, `operatorEmail` — админа, ответившего
  из консоли (`null` у ответов плагинов и у сообщений пользователя).
  `channel = null` — legacy-строка, клиенты рендерят её без бейджа. Для
  `BOT`-ответов решение принимает `MessageChannelService.resolveDelivery` по
  тому же гейту, что и мост, поэтому снимок и фактическая доставка не
  расходятся.
- **`MessageKind.BUTTON`** означает «пользователь нажал кнопку». Такой
  `Message` виден в консоли оператора, но **скрыт** из user-history и
  SSE-потока пользователя. Нажатие проходит тот же outbox-путь, что и текст:
  `BotPluginTask` заводится, а `dispatchAndReply` получает `kind=BUTTON` и
  предлагает payload только плагинам с `handlesCallbacks`.
- **`BotPluginTask`** — транзакционный outbox. Создаётся в той же
  `prisma.$transaction`, что и `Message(USER)` любого `kind`, и закрывается в
  той же транзакции, что и `Message(BOT)`.
- **`TaxiOrder` — и заказ, и строка-автомат визарда**: `status: DRAFT` со
  строковым `draftStep` — курсор визарда (`'from' | 'to' | 'dyn:<stepId>' |
'svc' | 'confirm'`), `serviceIds` — черновой набор услуг, `dynamicChoices`
  — ответы динамических шагов; при
  подтверждении строка переходит в `NEW` и фиксирует снимки (имена городов,
  подпись слота и количество пассажиров из ответов системных шагов, услуги с
  наценками, ответы динамических шагов, машина, цены), поэтому последующие
  правки словарей и шагов не переписывают прошлые заказы.
- **Занятость машины такси** — `carId` держится заказами `NEW`/`CONFIRMED`
  (`TAXI_CAR_BUSY_STATUSES`); `COMPLETED`/`CANCELLED` освобождают машину
  автоматически. `carId` — `SetNull`: дисплей опирается на снимки,
  `fromCity`/`toCity` — `Restrict` (город с подтверждёнными заказами
  не удалить, черновики сбрасываются транзакционно).
- **`onDelete: Cascade`** — на `ApiKey.user`, `Message.conversation`,
  `BotPluginTask.message`, `ButtonPreset.owner`, `TaxiCar.driver`,
  `TaxiCityPrice.fromCity/toCity` — админ-удаление аккаунта/водителя/города
  сносит всё зависимое.

## 7. Плагинная система бота и outbox-dispatch

Расширение точки «бот отвечает на сообщения пользователя». Полный контракт:

- Интерфейс
  `BotPlugin { name; menu?; handlesCallbacks?; canHandle(content, kind); handle({user, content, kind}) }`
  — [`backend/src/domain/plugins/bot-plugin.interface.ts`](../backend/src/domain/plugins/bot-plugin.interface.ts).
  Ответ — `BotPluginReply` (`string` или `{ text, buttons }`, когда ответ несёт
  inline-клавиатуру; объектная форма может нести `editLast: true` —
  «обнови последнее BOT-сообщение вместо добавления нового» — и
  `navigation: true` — «это навигационный экран плагина»).
- `menu` (`BotPluginMenuEntry`: `title` по языкам `en`/`ru` + `open({ user })`)
  — явное объявление пункта главного меню; без него плагин в меню не попадает
  и работает по прежнему контракту. Все четыре встроенных плагина объявляют
  пункт меню: `ping-pong`, `time`, `settings`, `taxi`. Слэш-команды плагинов:
  `/ping` и `/time` (голые алиасы `ping`/`time` сохранены), `/settings`, `/taxi`.
- Главное меню — модуль
  [`backend/src/domain/plugins/main-menu/main-menu.ts`](../backend/src/domain/plugins/main-menu/main-menu.ts)
  поверх реестра плагинов (design D1): локализованные тексты описания бота и
  кнопки «Перейти в главное меню» (`Back to main menu`), сборка кнопок
  `menu:open:<name>` в порядке регистрации, распознавание `/start` /
  `menu:home` / `menu:open:*`. Само меню — часть ядра диспетчера, а не плагин.
- `kind` (`BotPluginSourceKind` = `TEXT` / `BUTTON`) различает набранный текст
  и payload нажатой кнопки. Нажатия доходят **только** до плагинов, объявивших
  `handlesCallbacks = true`; иначе диспетчер даже не вызывает `canHandle`,
  поэтому payload, совпадающий с текстовым триггером (например кнопка пресета
  `ping`), остаётся тихим.
- DI-токен `BOT_PLUGINS = Symbol('BOT_PLUGINS')` предоставляется **один раз**
  через `useFactory` + `inject` (порядок = приоритет).
- Диспетчер `BotPluginsService` —
  [`backend/src/domain/plugins/bot-plugins.service.ts`](../backend/src/domain/plugins/bot-plugins.service.ts).

Поток `dispatchAndReply(conversationId, user, content, messageId, kind)`:

1. `prisma.botPluginTask.updateMany({ messageId, status: PENDING }` →
   PROCESSING)`— cluster-safe захват;`count === 0` → задача уже занята.
2. Перехват главного меню **до выбора плагина**: текстовый `/start` (trim, без
   учёта регистра) → новая реплика меню; кнопка `menu:home` → та же реплика с
   `editLast: true`; кнопка `menu:open:<name>` → `menu.open({ user })`
   целевого плагина, принудительный `editLast: true` и кнопка возврата;
   неизвестный/удалённый плагин → предупреждение в лог и меню с `editLast: true`.
   Реплики меню кнопку возврата не получают.
3. Иначе ищем `plugins.find((p) => (kind === 'TEXT' || p.handlesCallbacks === true)
&& p.canHandle(content, kind))`.
4. Если совпадения нет — `completeTask(messageId)` (DONE), выходим без reply.
5. `plugin.handle({user, content, kind})` (для `menu:open` — `menu.open`) в
   `try/catch`:
   - ошибка плагина → `Logger.error` + `completeTask(messageId)` **без reply**
     (изоляция — падающий плагин не влияет на пользователя и не ретраится);
   - успех → для навигационной реплики (`navigation: true` или `editLast: true`,
     а также любого старта из `menu:open:*`) диспетчер добавляет последней
     локализованную кнопку `menu:home` (если кнопок не было — она становится
     единственной); затем ответ проходит `prepareReply` (текст после trim обязан
     непустым, кнопки — тот же `buttonsSchema`, что и клавиатуры оператора
     (`parseOrThrow(buttonsSchema, ...)`), поэтому лимит 12 кнопок считается
     уже с кнопкой возврата); невалидный ответ = `Logger.error` + закрытая
     задача **без
     сообщения**, частичных ответов не бывает;
   - валидный → `$transaction` + `botPluginTask.updateMany(PROCESSING → DONE)`;
     тело транзакции зависит от `editLast`: без него — `message.create(
senderRole=BOT, content, buttons)`, с ним — обновление последнего
     `BOT`-сообщения диалога (новые `content` + снимок `buttons`), цели нет —
     фолбэк `message.create`.
6. `chatEvents.publish(ChatEvent)` — та же шина, что у `MockBotService.replyAsBot`;
   в событие кладутся и `buttons` ответа; правка несёт `edited: true` и
   `messageId` переписанной строки.
7. `processPendingTask` восстанавливает `kind` из `message.kind`
   (`BUTTON → 'BUTTON'`), поэтому sweep приводит к тому же плагину, что и
   живой путь (меню/кнопки `menu:*` — обычные USER-сообщения с outbox-задачей).

Восстановление после рестартов:

- `onApplicationBootstrap` → `runRecoverySweep()` + `setInterval(sweep, 30_000)`.
- Sweep: `PROCESSING` с `updatedAt < now() - 60_000` → обратно в `PENDING`,
  потом обход всех `PENDING` через обычный `dispatchAndReply`.
- Порог `STALE_PROCESSING_MS = 60_000` заметно выше типового времени
  обработки — живой cluster-worker не losing-ит задачу.
- `sweeping`-флаг защищает от параллельных sweep'ов в пределах процесса; при
  переходе на Redis флаг заменяется на Redlock (
  [`../BACKLOG.md`](../BACKLOG.md#2) — «now / do / when»).

Приёмка сообщения (общий хелпер `createMessageWithTask`, его используют и
`sendMessage`, и `submitButtonCallback`):

```ts
// backend/src/domain/services/chat.service.ts
const message = await this.createMessageWithTask({
  conversationId,
  senderRole: MessageSenderRole.USER,
  kind: MessageKind.TEXT, // или MessageKind.BUTTON для нажатия кнопки
  content,
});

// внутри — одна транзакция:
this.prisma.$transaction(async (tx) => {
  const created = await tx.message.create({ data });
  await tx.botPluginTask.create({ data: { messageId: created.id } });
  return created;
});
```

Гарантия: **или** сообщение пользователя + задача outbox, **или** ничего —
одинаково для набранного текста и для нажатия кнопки. Никакого «потерянного»
сообщения, если сервер упадёт между INSERT-ом и publish'ем.

Добавление нового плагина (полный чек-лист —
[`.agents/skills/bot-plugin-menu/SKILL.md`](../.agents/skills/bot-plugin-menu/SKILL.md)):

1. Папка `backend/src/domain/plugins/<name>/` — класс `BotPlugin` + юнит-тест
   рядом (сервис, нужный только этому плагину, живёт там же).
2. Объявить `menu` (`title` на `en`/`ru` + `open`), если плагин виден в
   главном меню (все пользовательские плагины; `open` возвращает стартовый
   экран в любом состоянии пользователя).
3. Провайдер в `AppModule.providers`.
4. Элемент `inject`-списка в `BOT_PLUGINS`-`useFactory` (позиция = приоритет
   и порядок кнопок главного меню).
5. `handlesCallbacks = true` — только если плагин правда реагирует на нажатия
   кнопок; текстовые плагины его не объявляют.
6. Навигационные экраны помечать `navigation: true` (а правку на месте — ещё
   и `editLast: true`), терминальные ответы оставлять строками без флагов;
   ручную кнопку `menu:home` и payload'ы `menu:*` не добавлять — их ведёт ядро
   главного меню. Клавиатура вместе с автоматической кнопкой меню обязана
   укладываться в 12 кнопок (`buttonsSchema`), `callbackData` — ≤ 64 байт
   Telegram; строки локализуются на `en`/`ru`.
7. `ChatService` и `BotPluginsService` **не трогаем**.
8. Юнит- и e2e-тесты на объявление меню, `/start` → `menu:open:<name>` →
   возврат в меню и на отсутствие кнопки у терминальных реплик.

`SettingsPlugin`
([`backend/src/domain/plugins/settings/settings.plugin.ts`](../backend/src/domain/plugins/settings/settings.plugin.ts))
— первый плагин с `handlesCallbacks = true`: `/settings` (и кнопка главного меню) открывает экран настроек новым навигационным сообщением (`navigation: true`) с кнопками поддерживаемых языков (текущий помечен `✓ `), а нажатие `settings:language:<en|ru>` сохраняет язык и подтверждает смену уже на новом языке. Ответы на кнопки переписывают экран на месте (`editLast: true`, `navigation: true`) — экран настроек живёт одним «пузырём» и получает автоматическую кнопку «Перейти в главное меню»; сам `/settings` остаётся новым сообщением. Вся область `settings:language:` принадлежит этому плагину, поэтому и
код вне перечня (`settings:language:de`, пустой код, список `ru,en`) даёт
ответ — сообщение об отказе на том активном языке, который остался, без
записи в профиль; payload чужих областей (`ping`, `presets:*`,
`settings:lang:*`) по-прежнему молчат. Отказ — обычный навигационный reply: он
переписывает сообщение настроек (история + SSE, при падении процесса —
recovery-sweep), поэтому HTTP-отклик нажатия остаётся `201` и текста ошибки не
содержит. Тексты живут в таблице `{ en, ru }` внутри плагина — общий i18n для
остальных строк отложен, см. [`../BACKLOG.md`](../BACKLOG.md).

`TaxiPlugin`
([`backend/src/domain/plugins/taxi/taxi.plugin.ts`](../backend/src/domain/plugins/taxi/taxi.plugin.ts))
— второй плагин с `handlesCallbacks = true` и первый плагин-визард: `/taxi`
стартует (или продолжает) конечный автомат поверх `DRAFT`-строки
`TaxiOrder` (design D4 — строковый `draftStep` это курсор
`'from' | 'to' | 'dyn:<stepId>' | 'svc' | 'confirm'`), поэтому недооформленный
заказ переживает рестарт, а повторный `/taxi` продолжает с сохранённого шага.
Активная последовательность вычисляется на каждом рендере: откуда → куда →
активные динамические шаги (сортировка `sortOrder`, затем `title`; шаг без
активных вариантов непроходим как отключённый) → услуги → подтверждение, поэтому
правки админа применяются на лету, а «Шаг N/M» считается из
последовательности (заголовок динамического шага — админский контент без
перевода). Ответы шагов живут в `dynamicChoices` черновика (upsert по шагу;
легаси-зеркала `passengerCount`/`departureSlotLabel` пересчитываются из
выборов), нажатие варианта — `taxi:opt:<optionId>` (≤ 64 байта Telegram);
кнопки `taxi:from/to/svc/done/confirm/back/page/cancel` ведут черновик,
устаревшие нажатия (другой шаг, отключённый вариант/шаг, легаси-payload-ы
`taxi:slot`/`taxi:pax`) отвечают репликой «визард не активен». Курсор
удалённого/отключённого шага ре-анкерится при первом рендере: первый
неотвеченный динамический шаг, иначе услуги (с записью в БД). «Назад»
(страница 1 шагов ≥ 2) откатывает курсор на шаг назад; возврат на
динамический шаг сбрасывает его ответ, на фиксированный — сохраняет поля;
повторный выбор сбрасывает нижестоящие ответы (`serviceIds` включая).
Шаги-словари пагинируются по 7 пунктов (`taxi:page:<n>` с клэмпом страниц,
`taxi:svc:<id>:<page>` несёт страницу toggle-а) — 7 пунктов + «Назад»/«Далее» +
«Готово» + «Отмена» + автоматическая кнопка меню укладываются в лимит
`MAX_BUTTONS = 12`. Все экраны визарда (вход `/taxi`, шаги, страницы,
toggle услуг, «Готово», подтверждение) помечены `navigation: true` —
диспетчер добавляет «Перейти в главное меню»; навигационные ветки (шаги,
страницы, toggle услуг, «Готово») дополнительно возвращают `editLast: true` —
визард живёт одним переписываемым «пузырём» (SSE-события несут
`edited`/`messageId`), а терминальные реплики (отказы, «визард не активен»,
`taxi:cancel`) остаются строками и приходят новыми сообщениями без кнопки
меню.
Подтверждение одной транзакцией
считает цену пары (`TaxiPriceMatrixService.pairPrice`), наценки услуг и
подбирает машину (`TaxiCarAssignmentService.findFreeCar` — вместимость только
по живому PAX-ответу, цвет — по живому ответу шага с флагом
`affectsCarMatching`, design D5/D11): нет
цены или свободной машины — отказ-реплика с сохранением черновика (после
освобождения машины повторное «Подтвердить» завершает заказ); в заказ
фиксируются снимки (города, `departureSlotLabel`/`passengerCount` из
легаси-зеркал, услуги, `dynamicChoices`, машина, цены), поэтому последующие
правки словарей и шагов не переписывают прошлые заказы, а сводка
подтверждения строится строками «заголовок шага: подпись варианта».
`taxi:cancel`
удаляет черновик. Все ветки возвращают `BotPluginReply` и не throw; тексты —
та же таблица `{ en, ru }`, что у SettingsPlugin.

Автообнаружение плагинов (без правки `app.module.ts`) отложено — см.
[`../BACKLOG.md`](../BACKLOG.md).

## 8. SSE и шины событий

- `ChatEventsService`
  ([`backend/src/domain/services/chat-events.service.ts`](../backend/src/domain/services/chat-events.service.ts)) —
  тонкая обёртка над RxJS `Subject`. Публикует `ChatEvent` в `next()`,
  подписывается через `asObservable()`+`filter`.
- `ChatController.@Sse('stream')` маппит события в `MessageEvent` и
  фильтрует по `conversationId`.
- `ChatEvent` несёт канальный снимок (`channel`/`botName`/`operatorEmail`),
  поэтому оба SSE-потока (`/chat` и `/mock-bot`) рендерят бейджи без
  дополнительного запроса.
- Правка (`editLast`) публикуется тем же `ChatEvent` с `edited: true` и
  `messageId` обновлённой строки — `/chat` и `/mock-bot` заменяют существующий
  пузырь вместо добавления нового.
- Клиент фронта — `EventSource` с `?apiKey=` (query-параметр разрешён
  `ApiKeyGuard`-ом; сам заголовок EventSource выставить не может).
- При `es.onopen` выставляется флаг `reconnected` и фронт **перезагружает
  историю** — иначе события, случившиеся во время разрыва, теряются.
- Долг: RxJS Subject не масштабируется на cluster-режим; при внедрении Redis
  заменяется на event bus / очередь (см. [`../BACKLOG.md`](../BACKLOG.md#1)).

## 9. Telegram Bridge (двусторонний мост)

[`backend/src/domain/services/telegram-bridge.service.ts`](../backend/src/domain/services/telegram-bridge.service.ts)
— инфраструктурный сервис, связывающий внутренний chat-движок с Telegram Bot API.

**Типы плагинов бота и активный бот для входа:**

- `TelegramBot.pluginType` делит ботов на `CHAT` (обычный чат-бот,
  обрабатывается мостом), `AUTH` (бот-авторизатор для входа через Telegram) и
  `MIXED` (тот же бот обслуживает и обычный чат, и вход через Telegram).
  Новые и существующие до миграции боты получают `CHAT` по умолчанию.
- `TelegramBot.isLoginActive` отмечает единственного активного бота для входа.
  Установить `true` можно только боту с `pluginType=AUTH` или `MIXED`,
  `isActive=true` и непустым `botUsername`; иначе CRUD отвечает `400` без
  изменений. Включение выполняется в транзакции: сброс `isLoginActive=false` у
  всех остальных ботов и обновление целевого.
- При выключении бота (`isActive=false`), смене типа на `CHAT`, очистке
  `botUsername` признак `isLoginActive` сбрасывается автоматически; удаление
  активного бота просто убирает строку. Публичный выбор активного бота для
  входа: `isLoginActive=true AND isActive=true AND pluginType IN (AUTH, MIXED) AND botUsername IS NOT NULL`.

**Вход через Telegram (`AUTH`/`MIXED`-бот):**

- Публичные эндпоинты без `ApiKeyGuard` (`TelegramLoginController`):
  `GET /api/v1/auth/telegram` (доступность и данные активного бота),
  `POST /api/v1/auth/telegram/sessions` (сырой 43-символьный хэш,
  deep-link `https://t.me/<botUsername>?start=<хэш>`, TTL 10 минут; в БД
  пишется только SHA-256-дайджест; `400` без активного бота) и
  `GET /api/v1/auth/telegram/sessions/:hash` (`PENDING`/`CONFIRMED` с
  одноразовой выдачей секрета `apiKey` через атомарный перевод в `CONSUMED`/
  `CONSUMED`/вычисляемый `EXPIRED`; `404` для неизвестного хэша).
- `TelegramAuthPlugin` (`domain/plugins/auth/telegram-auth.plugin.ts`)
  обрабатывает `/start <хэш>` (для `AUTH`-бота — все обновления, для `MIXED` —
  только `/start <payload>`, не распознанный как токен привязки чата) через
  `TelegramLoginService.confirmLogin`: в
  одной транзакции сессия `PENDING → CONFIRMED`, поиск/создание
  `TelegramAuthIdentity` и активного пользователя `USER`
  (`telegram-<id>@telegram.local`, случайный пароль), выпуск ключа
  `Telegram login` и привязка чата к боту только при пустой цели; любой сбой
  откатывает всю транзакцию. Остальной текст и нажатия кнопок получают
  короткую подсказку, `ChatService`/`BOT_PLUGINS` не вызываются.
- Ответы бота авторизации отправляются best-effort с коротким таймаутом
  (`AUTH_REPLY_TIMEOUT_MS`): недоступность Telegram логируется и не откатывает
  подтверждённый вход. У публичных эндпоинтов входа нет rate limiting —
  ограничение вынесено в бэклог (хэш 256-битный, сессии короткоживущие и
  одноразовые).

**Поток вебхука:**

- `TelegramWebhookController` (`POST /api/telegram/webhook/:botId`,
  `VERSION_NEUTRAL`) принимает JSON `Update` от Telegram; без `ApiKeyGuard`.
- Аутентификация — заголовок `X-Telegram-Bot-Api-Secret-Token`, сверяемый с
  `TelegramBot.webhookSecret`. Несовпадение → `403`, update не обрабатывается.
- `VERSION_NEUTRAL` гарантирует стабильность URL: уже зарегистрированные в
  Telegram вебхуки не «отвалятся» при переходе API на v2.
- После проверки секрета и `isActive` мост маршрутизирует обновление по
  `pluginType`: `AUTH` уходит обработчику из токена
  `TELEGRAM_BOT_UPDATE_HANDLERS` (`TelegramAuthPlugin`); `CHAT` остаётся на
  существующей логике сообщений/callback без изменений; `MIXED` обрабатывается
  чат-мостом как `CHAT`, но `/start <payload>`, не являющийся валидным токеном
  привязки чата, передаётся в `AUTH`-обработчик (подтверждение входа или его
  подсказка).

**Исходящие (BOT → Telegram):**

- `onApplicationBootstrap` подписывается на `chatEvents.streamAll()`;
  фильтр `senderRole === 'BOT'`.
- Резолвит `conversationId → user`; пропускает только при
  `telegramBotId != null` **и** `telegramChatId` непуст **и** `bot.isActive`
  — тот же гейт вынесен в `MessageChannelService.resolveDelivery`, которым
  пользуются `MockBotService.replyAsBot` и `BotPluginsService.dispatchAndReply`
  для снимка `BOT`-ответов, поэтому снимок не может разойтись с доставкой.
- Текст + `buttons` (из `ChatEvent`) → `TelegramSender.sendMessage`; кнопки с
  `callbackData` > 64 **байт** в разметку не кладутся (лимит Telegram), чтобы
  `sendMessage` не получил `400`.
- Правки (`ChatEvent` с `edited: true`) доставляются через `editMessageText`
  по сохранённому `telegramMessageId` BOT-строки; ошибка Telegram
  «message is not modified» (текст и клавиатура уже совпадают) считается
  успешной правкой без фолбэка, а без id или при любом другом отказе —
  фолбэк новым сообщением с обратной записью нового id.
- Реестр `TelegramSender` (grammy `Bot` per bot id) вынесен в общий
  `TelegramSenderRegistry` (`domain/services/telegram-sender-registry.service.ts`)
  и кешируется; им пользуются и мост, и `TelegramAuthPlugin`. При смене
  токена (`invalidateSender`) сендер пересоздаётся.

**Входящие (Telegram → internal):**

- `/start <token>` → `TelegramBindingService.consumeToken(token, chatId)` →
  `user.telegramChatId = chatId`, затем `ChatService.sendStartMenu(user,
{ channel: 'TELEGRAM', botName })` — стартовое главное меню (описание +
  кнопки плагинов) сохраняется BOT-сообщением и уходит в Telegram по
  исходящей подписке вместо прежнего текста «Chat linked successfully!»;
  невалидный/истёкший токен → `⚠️ Invalid or expired token.` без меню.
- Голый `/start` от привязанного `chatId` — обычный текстовый путь в
  диспетчер, его ответ-меню сохраняется и доставляется с кнопками.
- Текст от привязанного `chatId` → тот же outbox-путь, что
  `ChatService.sendMessage(user, text, { channel: 'TELEGRAM', botName })`
  (без `source` — `WEB`); ответ бота уходит по исходящей подписке.
- `callback_query` от привязанного `chatId` → `answerCallbackQuery` (снять
  спиннер) + `ChatService.submitButtonCallback(user, { callbackData }, source)`
  с тем же `TELEGRAM`-снимком источника.
- От непривязанного `chatId` / выключенного бота — тихий игнор.

**Почему `instances: 1` в `ecosystem-prod.config.cjs`:**

`ChatEventsService` — in-memory RxJS `Subject`. При cluster-режиме (>1 воркер)
каждый процесс получает свою копию события и отправляет исходящее в Telegram
повторно. До внедрения Redis-дедупликации (см.
[`BACKLOG.md`](../BACKLOG.md) #1/#2) удерживается `instances: 1`.

## 10. Guards и роли

- `ApiKeyGuard` — читает `x-api-key` **или** `?apiKey=`, резолвит
  `findActiveByKey(key) → KeyLookupResult` (`{apiKey,user}` | `{error: '...'}`
  с специфичным сообщением: «API key expired», «User is inactive» и т.п.).
- `AdminGuard` — требует `role === ADMIN` на запросе; навешивается **вторым**
  на админ-эндпоинты.
- Роли: `USER`, `ADMIN`, `GUEST` (Prisma enum `Role`). Дефолт при
  регистрации — `USER`.

## 11. Frontend-структура (Angular)

Standalone-компоненты + `signal()` + `@if/@for`-контроль. Код фронтенда
разложен на две зоны (design D5) поверх инфраструктуры в корне `app/`
(`navbar/`, `auth.guard.ts`, `auth.interceptor.ts`, `session.service.ts`,
`utils/`, `app.routes.ts`):

- **`src/app/crud/`** — типовые CRUD-страницы и их data-source: `taxi/`
  (layout-шелл, страницы справочников cities/services/departure-slots/
  passenger-options/drivers, [`taxi-catalog.service.ts`](../frontend/src/app/crud/taxi/taxi-catalog.service.ts)),
  `telegram-bots-admin/`; здесь же общая обвязка hey-api SDK:
  `sdk-client.ts` (клиент с x-api-key и 401→expire) и `sdk-error.ts`
  (`unwrap` → `TaxiApiError` с человекочитаемым русским сообщением).
- **`src/app/domain/`** — доменные экраны: `chat/`, `dashboard/`, `login/`,
  `profile/`, `mock-bot/`, `taxi/` (страницы orders/prices,
  `taxi-pricing.service.ts`, `taxi-orders.service.ts`). Страница `/profile`
  показывает данные аккаунта и кнопку «Привязать Telegram» (запускает
  `POST /api/v1/telegram/launch`). Домен переиспользует `crud/sdk-*` — правило
  «domain → crud разрешён, crud → domain запрещено» то же, что на бэкенде.

Ключевые места:

- [`frontend/src/app/app.routes.ts`](../frontend/src/app/app.routes.ts) —
  `/login`, `/chat`, `/profile`, `/mock-bot`, `/telegram-bots`, `/taxi`
  (админ-раздел такси: layout-шелл под `requireAdminGuard` + семь
  lazy-дочерних страниц), дашборд под `requireAuthGuard`.
- `SessionService` — signal + `localStorage`; `restore()` (идемпотентный,
  вызывается из `provideAppInitializer`, а не из конструктора —
  см. [http-in-constructor-interceptor-cycle](pitfalls.md#http-in-constructor-interceptor-cycle))
  возвращает в сессию сохранённый ключ после F5, `whenReady()` — точка
  ожидания для guards; `syncTimezone()` вызывает `PATCH /auth/me` после
  логина при несовпадении IANA-таймзоны браузера.
- `auth.interceptor.ts` — подмешивает `x-api-key`; `401` завершает сессию.
- `ChatService` — `EventSource` на `/api/v1/chat/stream?apiKey=…`, сигнал
  `reconnected` и refetch истории.
- `MockBotService`, `ButtonPresetsService` — консоль оператора: переключение
  между пользователями, reply с кнопками, CRUD пресетов.
- Сервисы зоны такси: [`crud/taxi/taxi-catalog.service.ts`](../frontend/src/app/crud/taxi/taxi-catalog.service.ts) —
  data-source справочников (сигналы + CRUD) для страниц `/taxi`;
  [`domain/taxi/taxi-pricing.service.ts`](../frontend/src/app/domain/taxi/taxi-pricing.service.ts) —
  матрица цен, `setPairPrice`, `autoCalc`;
  [`domain/taxi/taxi-orders.service.ts`](../frontend/src/app/domain/taxi/taxi-orders.service.ts) —
  ордера со статусами через patch-in-place.
- `utils/message-identity.ts` — общий для `/chat` и `/mock-bot` helper
  бейджей и цветов идентичности: ключ `bot:<name>` / `operator:<email>`,
  хэш → класс `msg-identity-0…7`; палитра — глобальные CSS-переменные в
  `styles.css` (в `styles` компонента импортируемые константы AOT не
  разрешает).

Jest-тесты компонентов, Playwright-e2e — см. [`testing.md`](testing.md).

## 11. Тестовый контур (краткий обзор)

- **Backend unit** (`vitest`) — `backend/src/**/*.spec.ts`; 354 теста на
  момент написания документа.
- **Backend e2e** — `backend/test/*.e2e-spec.ts` против **живого** бэкенда
  через сгенерированный OpenAPI SDK. 161 тест (15 файлов), без
  `Test.createTestingModule`; файлы идут строго друг за другом
  (`fileParallelism: false` — общая dev-БД и пересекающиеся домены).
- **Frontend unit** — Jest + `jest-preset-angular`; 187 тестов.
- **Frontend e2e** — Playwright против прод-стека (`start:prod`) или dev
  (`:4200`);详见 [`testing.md`](testing.md).

## Источники

| Файл                                                                                                    | Роль в этом документе                                |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [`backend/src/main.ts`](../backend/src/main.ts)                                                         | Bootstrap, prefix, versioning, Swagger               |
| [`backend/src/api-version.ts`](../backend/src/api-version.ts)                                           | `API_VERSION_V1`                                     |
| [`backend/src/app.module.ts`](../backend/src/app.module.ts)                                             | Единственный Nest-модуль                             |
| [`backend/src/domain/plugins/*`](../backend/src/domain/plugins)                                         | BOT_PLUGINS, dispatcher, outbox sweep                |
| [`backend/src/crud/services/*`, `backend/src/domain/services/*`](../backend/src/domain/services)        | entity-CRUD + use-case сервисы                       |
| [`backend/src/guards/*`](../backend/src/guards)                                                         | ApiKeyGuard, AdminGuard                              |
| [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma)                                       | Модель данных, enums, cascade                        |
| [`backend/openapi-ts.config.ts`](../backend/openapi-ts.config.ts)                                       | Конфигурация генератора SDK                          |
| [`frontend/proxy.conf.json`](../frontend/proxy.conf.json)                                               | Прокси dev-сервера                                   |
| [`frontend/angular.json`](../frontend/angular.json)                                                     | `outputPath: '../backend/client'`, serve.proxyConfig |
| [`.agents/skills/backend-module-topology/SKILL.md`](../.agents/skills/backend-module-topology/SKILL.md) | Жёсткое правило «один AppModule» + BACKLOG           |
| [`.agents/skills/service-layer-split/SKILL.md`](../.agents/skills/service-layer-split/SKILL.md)         | Правило «CRUD vs use-case»                           |
| [`.agents/skills/controller-dto-swagger/SKILL.md`](../.agents/skills/controller-dto-swagger/SKILL.md)   | Правило DTO + Swagger                                |
