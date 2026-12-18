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
  `login/`, and the taxi use-case pages + services in `taxi/` (orders,
  price matrix with auto-calc).

Dependency rule: **crud → domain is forbidden; domain → crud is allowed** —
mirroring the backend split (see
[`../backend/README.md`](../backend/README.md#source-layout-crud-vs-domain)).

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

### Conversation views in `/chat`

The user chat page has a left sidebar of **conversation views**:
[`src/app/domain/chat/chat-views.ts`](src/app/domain/chat/chat-views.ts)
builds the list from the message history and the session profile — «Вся
переписка» (everything, the default) and «Мок-сервер бот» (the web channel)
are always present, followed by one entry per Telegram bot seen in the dialog
(keyed by the `botName` channel snapshot) plus the profile's assigned bot even
before any message with it exists.

View membership follows the channel snapshot, not `deliveredTo`: `WEB`
messages belong to the mock-bot view, `TELEGRAM` messages with a bot name to
that bot's view, and legacy rows without a snapshot stay visible only in «Вся
переписка» (the delivery copies in `deliveredTo` deliberately do not spread a
reply across views). The message list is a derived filter over the single SSE
stream, so live replies appear inside the open view, replies from other bots
stay hidden until their view is opened, and edit-in-place events still rewrite
the existing bubble in place.

The composer is disabled inside a Telegram view with a hint — a message sent
from the web UI would be recorded with `channel = WEB` and land in the wrong
thread; write to the bot in Telegram instead.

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
  «Фильтр по цвету машины» checkbox binds a step to the car-assignment
  color filter);
- **Drivers** — driver cards with nested cars (plate, seats, feature
  checkboxes); the card header carries «Изменить» (activates the bottom edit
  form and scrolls to it) and «Удалить» (delete with confirmation);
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
