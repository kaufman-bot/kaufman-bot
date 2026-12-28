# KaufamnBot

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 19.2.27.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Karma](https://karma-runner.github.io) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Source layout: `crud/` vs `domain/`

`frontend/src/app` is split into two feature zones on top of shared
infrastructure at the `app/` root (`app.component` with the navbar,
`app.routes.ts`, `auth.guard.ts`, `auth.interceptor.ts`,
`session.service.ts`, `utils/`):

- `crud/` — plain entity admin screens and the shared data plumbing:
  `telegram-bots-admin/`, the taxi dictionary pages + layout shell in
  `taxi/`, and the generated-SDK helpers (`sdk-client.ts`, `sdk-error.ts`).
- `domain/` — business-logic screens: `chat/`, `mock-bot/`, `dashboard/`,
  `login/`, `profile/`, and the taxi use-case pages + services in `taxi/` (orders,
  price matrix with auto-calc).

Dependency rule: **crud → domain is forbidden; domain → crud is allowed** —
mirroring the backend split (see
[`../backend/README.md`](../backend/README.md#source-layout-crud-vs-domain)).

## Вход через Telegram

[`TelegramLoginService`](src/app/domain/login/telegram-login.service.ts)
инкапсулирует публичный вход через активного Telegram-бота:

- загружает доступность один раз через `GET /api/v1/auth/telegram` (ошибка
  загрузки трактуется как `enabled = false`, поэтому кнопка просто скрыта);
- по клику создаёт браузерную сессию `POST /api/v1/auth/telegram/sessions`,
  открывает deep-link `https://t.me/<bot>?start=<хэш>` в новой вкладке и
  опрашивает `GET /api/v1/auth/telegram/sessions/:hash` примерно раз в 2 секунды
  до `expiresAt` (таймер и подписки чистятся при отмене и уничтожении сервиса);
- при `CONFIRMED` вызывает обычный `SessionService.login(apiKey)` и переходит на
  `/chat`, при `EXPIRED`/`CONSUMED`/ошибке показывает сообщение и останавливает
  опрос; повторный клик после выхода создаёт новую сессию с новым хэшем.

Для неавторизованного пользователя кнопка «Войти с помощью Telegram» рядом с
«Вход» в [`navbar`](src/app/navbar/navbar.component.ts) и на странице
[`/login`](src/app/domain/login/login.component.ts) видна только когда
`enabled: true`; там же показываются ожидание подтверждения и ошибки/истечение.
Jest-спеки (`telegram-login.service.spec.ts`, `navbar.component.spec.ts`,
`login.component.spec.ts`) покрывают успех, истечение, ошибки, остановку опроса
и видимость/запуск кнопки (`npm test`).

### Админка Telegram-ботов

В [админке ботов](src/app/crud/telegram-bots-admin/telegram-bots-admin.component.ts)
(`/telegram-bots`) в форме создания/редактирования и в таблице доступны
новые поля:

- `pluginType` — select `CHAT` (обычный чат-бот), `AUTH` (бот авторизации,
  обслуживает вход через Telegram) или `MIXED` (чат и авторизация одновременно);
- `isLoginActive` — чекбокс «Активный бот для входа» в форме и одноимённая
  колонка-чекбокс в таблице. После успешного сохранения список перезагружается
  с бэкенда, поэтому автоматический сброс признака у другого бота сразу виден;
  если бэкенд отклонил включение (например, бот не `AUTH`/`MIXED`, выключен или
  без `username`), чекбокс в таблице возвращается в прежнее состояние и под
  таблицей показывается понятное сообщение об ошибке.

Сервис [`TelegramBotsSource`](src/app/crud/telegram-bots-admin.service.ts)
передаёт новые поля в `POST/PATCH /api/v1/telegram/bots` и переводит отказ
допустимости активного бота для входа в русское пояснение. Jest-спеки
`telegram-bots-admin.component.spec.ts` и `telegram-bots-admin.service.spec.ts`
покрывают колонки, переключатель, автосброс, ошибку и отправляемые поля.

## Профиль

Раздел [`/profile`](src/app/domain/profile/profile.component.ts) доступен
авторизованному пользователю по ссылке «Профиль» в навбаре (под
`requireAuthGuard`). Он показывает e-mail, роль и назначенного Telegram-бота
(или мок-сервер). Кнопка «Привязать Telegram» выполняет ту же логику, что
раньше кнопка «Запустить телеграм бота» в навбаре: `POST /api/v1/telegram/launch`
создаёт одноразовый deep-link и открывает `t.me/<bot>?start=<token>` для
привязки чата к аккаунту. Если пользователю не назначен Telegram-бот, кнопка
неактивна и показывается пояснение. Jest-спека
`domain/profile/profile.component.spec.ts` покрывает отображение данных,
запуск привязки и недоступность кнопки для мок-цели.

## Chat UI: badges, quotes and identity colors

Both chat screens render the channel snapshot the API returns on every message
(`channel`, `botName`, `operatorEmail`) — see the backend
[README](../backend/README.md#message-channel-snapshot). Delivery badges are
derived from the `deliveredTo` list the API reports on every message:

- **`/chat` (user)** — own messages carry `отправлено из веб-чата` or
  `отправлено из Telegram · <bot>`; bot replies show `доставлено в Telegram`
  only when the reply actually reached Telegram (`deliveredTo` includes
  `TELEGRAM`) and no delivery badge for web-only replies. A console reply is
  signed with the operator email, a plugin reply with `Бот`.
- **`/mock-bot` (operator)** — incoming messages show the source (`из веб-чата`
  / `из Telegram · <bot>`, including pressed buttons), replies show the operator
  email plus the delivery badge (`доставлено в веб` or
  `доставлено в веб + Telegram · <bot>` when the bot name is known), and the
  conversation list marks the channel of the last message with a chip
  (`веб-чат` / `Telegram`).
- **Legacy rows** (`channel = null`) render without a badge.

### Replies with a quote

In `/mock-bot` every incoming user message has a **«Ответить»** button (text
and button-press messages alike). Picking a target shows a quote preview above
the composer with an **«Отменить»** link; the next reply is sent with
`replyToMessageId` in the POST body, and the target resets after a successful
send or when another conversation is opened.

Both screens render the quoted sender and text in a small block above the
reply content (`replyTo` on the message payload — history and SSE).

Messages are also **color-coded by identity**:
[`src/app/utils/message-identity.ts`](src/app/utils/message-identity.ts) derives
a stable key (`bot:<name>` or `operator:<email>`, no key for anonymous legacy
paths), hashes it and maps it onto one of eight palette slots
(`msg-identity-0` … `msg-identity-7`). Different bots or operators normally get
different bubbles (two keys can share a slot — the badge text still
disambiguates them), and the same identity keeps its color on both screens.
The palette lives in the global [`src/styles.css`](src/styles.css) as custom
properties (`--msg-deep` for solid user/reply bubbles, `--msg-tint` +
`--msg-accent` border for the other side), because component `styles` cannot
reference imported constants under AOT.

Jest specs for both components cover badge text, operator signatures, identity
classes and legacy messages (`npm test`); `npm run build` verifies the
production bundle.

## Taxi admin console (`/taxi`)

The taxi domain has an operator UI at [`/taxi`](src/app/app.routes.ts): the
[`TaxiAdminLayoutComponent`](src/app/crud/taxi/taxi-admin-layout.component.ts)
shell is guarded once with `requireAdminGuard` in `app.routes.ts` (the
children inherit it), renders a six-item sidebar with `routerLinkActive`
highlighting and a nested `<router-outlet>`. Every page is a lazy child route
(`taxi/cities|services|dynamic-steps|drivers|prices|orders`,
`/taxi` redirects to `/taxi/cities`), and ADMIN users get a «Такси» link in
the navbar.

The pages share one template — a table, a signal-based form (`[ngModel]` +
`(ngModelChange)`, selects use `[selected]`) and delete-with-confirmation,
with `400`/`409` errors surfaced through the shared `ApiError` helper:

- **Cities** — route points with kilometrage (drives the price auto-calc);
- **Services** — extra services with a surcharge and the «car feature» flag;
- **Dynamic steps** — wizard step cards with their nested option tables
  (add/edit/delete options; the system «Время выезда» and «Количество
  человек» steps hide deletion, PAX options carry the passenger count, the
  «Влиять на подбор машины» checkbox makes the step filter the car
  auto-assignment);
- **Drivers** — driver cards with nested cars (plate, seats, feature
  checkboxes) that are added, edited (the row «Редактировать» prefills the
  nested car form) and deleted; the card header carries «Изменить»
  (activates the bottom edit form and scrolls to it) and «Удалить» (delete
  with confirmation);
- **Prices** — the symmetric city-pair matrix with manual pair editing and a
  «Рассчитать автоматически» button;
- **Orders** — the order table with passenger, route, dynamic step answers
  (`Шаг: вариант`), prices and the assigned car, a status filter (empty value
  = the backend default of active NEW+CONFIRMED orders) and a status select.

The user-facing half of the domain is the chat wizard plugin — see
[`../backend/README.md`](../backend/README.md#taxi-ordering). The generated
OpenAPI SDK is wrapped by three services: the catalog data-source
[`TaxiCatalogService`](src/app/crud/taxi/taxi-catalog.service.ts) feeds the
dictionary pages, [`TaxiPricingService`](src/app/domain/taxi/taxi-pricing.service.ts)
drives the price matrix and
[`TaxiOrdersService`](src/app/domain/taxi/taxi-orders.service.ts) handles the
order table; Jest specs cover the layout (sidebar, guard, navbar link) and
the key pages (`npm test`), `npm run build` verifies the bundle.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
