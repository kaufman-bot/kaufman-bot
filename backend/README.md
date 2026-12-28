<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Source layout: `crud/` vs `domain/`

`backend/src` is split into two feature zones on top of shared infrastructure
at the `src/` root (`guards/`, `prisma/`, `constants/`, `utils/`,
`interfaces/`, `schemas/`, `errors/`, `seed/`, `app.module.ts`, `main.ts`):

- `crud/` — plain entity CRUD: `controllers/`, `services/`, `dto/`. The DTO
  contracts shared by both zones (`error.dto.ts`, `keyboard.dto.ts`) also
  live here.
- `domain/` — business logic and use-cases: `controllers/`, `services/`,
  `dto/`, `interfaces/` (shared domain types, one file per type),
  `plugins/` (one folder per plugin: `ping-pong/`, `time/`, `settings/`,
  `taxi/`; the dispatcher `bot-plugins.service.ts` and the
  `bot-plugin.interface.ts` token stay in the folder root; a service used
  only by one plugin lives in that plugin's folder —
  `taxi-car-assignment.service.ts` in `taxi/`).
- `schemas/` — Zod validation & DTO-mapper schemas, one schema per file,
  parsed at the entry point of a public service method.
- `errors/` — the domain-error hierarchy (`AppError` + `ValidationError`/
  `UnauthorizedError`/`ForbiddenError`/`NotFoundError`/`ConflictError`
  carrying `code`/`message`), the `error-codes.ts`/`error-messages.ts`
  contract tables, the `parseOrThrow` Zod bridge and the global
  `HttpExceptionFilter` (registered via `APP_FILTER` in `AppModule`).

Dependency rule: **crud → domain is forbidden; domain → crud is allowed**.
The couplings that violated the rule are resolved this way: business
operations that used to sit in crud controllers (price-matrix `auto-calc`,
user `telegram-target`) live in dedicated domain controllers on the same
route prefix with the original `operationId`s (the OpenAPI contract and the
generated SDK stay untouched), and the fire-and-forget webhook sync of the
bots crud controller goes through the `BotWebhookSyncPort` interface in
`src/interfaces/` (implementation: domain `TelegramWebhookService`, bound in
`AppModule` via `useExisting`).

## Validation & error conventions

- **Validation** goes through a Zod schema in `schemas/`
  (`parseOrThrow(schema, value, ERROR_CODES.X)` at the top of a public
  service method) — no hand-rolled `normalize*` copies; DTO-mapper
  schemas build DTOs from rows via `transform`. See
  [`.agents/skills/zod-validation/SKILL.md`](../.agents/skills/zod-validation/SKILL.md).
- **Errors** are domain errors: `new NotFoundError(ERROR_CODES.X,
ERROR_MESSAGES.X)` — codes and verbatim texts live in the shared
  `errors/` tables, and the global `HttpExceptionFilter` maps the error
  kind to 400/401/403/404/409. Nest HTTP exceptions are reserved for
  controllers and guards. See
  [`.agents/skills/domain-errors/SKILL.md`](../.agents/skills/domain-errors/SKILL.md).
- **Shared code** (limits, regexes, busy-status lists) lives in
  `constants/<domain>.constants.ts`; shared types live in the zone's
  interfaces folder. See
  [`.agents/skills/shared-code-placement/SKILL.md`](../.agents/skills/shared-code-placement/SKILL.md).

## Web Chat with Mock Bot

This project includes a web chat system where users can communicate with a mock bot through a web interface, and operators can manage conversations through a console.

### Features

- **User Chat** (`/chat`): Web interface for users to send messages to the bot and receive real-time responses via SSE (Server-Sent Events)
- **Mock Bot Console** (`/mock-bot`): Operator interface to view all conversations, read messages, and reply on behalf of the bot
- **API Key Authentication**: Secure access using API keys with role-based permissions (USER/ADMIN)
- **Real-time Updates**: SSE streams for instant message delivery without page reloads

### API Endpoints

#### Authentication

- `POST /api/v1/auth/login` — Login with API key, returns user profile (`language` included)
- `GET /api/v1/auth/me` — Profile behind the presented API key
- `PATCH /api/v1/auth/me` — Self-service profile update (body: `{ timezone?: string | null, language?: 'en' | 'ru' | null }`; an IANA time zone, `null` clears it; `language` is validated against the supported set — anything else is `400`, an omitted field keeps the stored value)

#### User Chat (requires USER or ADMIN role)

- `GET /api/v1/chat/messages` — Get message history for the authenticated user's conversation (`kind: BUTTON` callbacks are filtered out)
- `POST /api/v1/chat/messages` — Send a message to the bot (body: `{ content: string }`)
- `POST /api/v1/chat/button-callbacks` — Notify the server that an inline keyboard button was pressed (body: `{ callbackData: string }`, up to 256 chars, returns 201 with the persisted `kind: BUTTON` message; the response must NOT be appended to the user's local chat list — a plugin that opted into callbacks replies as an ordinary `BOT` message over SSE)
- `GET /api/v1/chat/stream` — SSE stream for real-time messages (use `?apiKey=` query param); events with `kind: BUTTON` are suppressed for the user subscriber

#### Mock Bot Console (requires ADMIN role)

- `GET /api/v1/mock-bot/conversations` — List all user conversations with unread counts
- `GET /api/v1/mock-bot/conversations/:userId/messages` — Get messages for a specific user's conversation (the operator sees every message, including `kind: BUTTON` callbacks the user pressed)
- `POST /api/v1/mock-bot/conversations/:userId/messages` — Reply as bot (body: `{ content?: string, buttons?: KeyboardButtonDto[], replyToMessageId?: string }`; at least one of content/buttons must be non-empty, otherwise 400; `replyToMessageId` must point to a USER message of this conversation — a missing, foreign-conversation or BOT target is rejected with 400)
- `GET /api/v1/mock-bot/stream` — SSE stream for all conversation events (use `?apiKey=` query param)
- `GET /api/v1/mock-bot/presets` — List the calling admin's button presets
- `POST /api/v1/mock-bot/presets` — Create a preset (body: `{ name: string, buttons: KeyboardButtonDto[] }`, 201)
- `PATCH /api/v1/mock-bot/presets/:id` — Update caller-owned preset (body: partial `{ name?, buttons? }`, 200; foreign ids → 404)
- `DELETE /api/v1/mock-bot/presets/:id` — Delete caller-owned preset (204; already-sent messages keep their button snapshot; foreign ids → 404)

### Environment Variables

Add these to `backend/.env` to seed default users on startup:

```bash
# User 1 (regular USER role)
USER1_EMAIL=user1@example.com
USER1_PASSWORD=password123
USER1_API_KEY=sk-user1-key-here

# User 2 (regular USER role)
USER2_EMAIL=user2@example.com
USER2_PASSWORD=password456
USER2_API_KEY=sk-user2-key-here
```

The `SeedService` will automatically create these users and their API keys on application startup. If variables are missing, a warning is logged and the user is skipped.

## Bot Plugins

Reactions to user chat messages live in pluggable services
(`backend/src/domain/plugins/`), not in the chat core. Every plugin:

- implements the single `BotPlugin` interface from `bot-plugin.interface.ts` — `name`, optional `menu` (`title` for every supported language + `open({ user })` returning the plugin's start screen), `canHandle(content, kind)` (exact, trimmed, case-insensitive matching is up to the plugin) and `handle({ user, content, kind })` returning either reply text or `{ text, buttons, editLast?, navigation? }` when the reply carries an inline keyboard;
- declares `handlesCallbacks = true` only if it also wants pressed inline buttons; without it a button payload is never offered to the plugin, so a payload colliding with a text trigger (e.g. `ping`) stays silent;
- is registered in `AppModule` as its own provider and added to the `inject` list of the single `BOT_PLUGINS` factory — Nest does not merge several providers of one token into an array, so the token is aggregated once via `useFactory`; the `inject` order is the dispatch priority.

`kind` is `TEXT` for a typed message and `BUTTON` for a pressed button (its `callbackData` arrives as `content`).

When a user sends a chat message or presses a button, `ChatService` hands it to the plugin dispatcher (`BotPluginsService`): the first plugin whose `canHandle` matches produces the reply, which is persisted as a `BOT` message and delivered over the chat SSE stream like any other bot reply. A reply object may set `editLast: true`: the dispatcher then rewrites the conversation's latest `BOT` message in place (new text + buttons snapshot) instead of appending a row — falling back to a new message when there is nothing to update — and the chat DTOs / SSE events flag such updates with `edited: true` plus the updated row's `messageId`. Buttons of a reply are validated with the same `buttonsSchema` as operator keyboards (the dispatcher runs `parseOrThrow(buttonsSchema, ...)` on the plugin reply) and stored as an immutable snapshot on the message row; an invalid reply is logged and sends nothing. A plugin failure never fails the user's own message; plugin order in `AppModule` is the dispatch priority.

**Main menu** (`backend/src/domain/plugins/main-menu/`) is handled by the dispatcher core before plugin matching (design D1): the exact text `/start` (trimmed, case-insensitive) replies with a new bot message containing the localized bot description and one button per plugin that declared `menu` (`title` on `en`/`ru` + `open`), in registration order; a plugin without `menu` is absent from the menu. The button payload `menu:home` rebuilds the menu in place (`editLast`); `menu:open:<plugin.name>` calls the plugin's `menu.open({ user })`, forces `editLast: true` (so the menu message is replaced by the plugin's start screen) and logs a warning + shows the menu when the plugin is unknown or removed. Navigation screens (an object reply with `navigation: true` or `editLast: true`, and any plugin opened via `menu:open:*`) automatically get the localized «Перейти в главное меню»/`Back to main menu` button (`menu:home`) as the last button before `buttonsSchema` validation, so the 12-button cap covers it; terminal replies (receipts, cancellations, errors, and `/ping`/`/time` answers outside the menu) stay bare strings/new messages without it. The menu itself never carries a back button. These `menu:*` payloads are platform navigation and require no `handlesCallbacks` from plugins.

Built-in plugins (all four declare a localized `menu` item):

- **PingPongPlugin** — replies `pong` to the exact `/ping` command or its legacy alias `ping`;
- **TimePlugin** — replies with the current server time formatted in the user's IANA time zone (falls back to UTC when unset), e.g. `2026-11-01 12:34:56 (Europe/Moscow)`, to the exact `/time` command or its legacy alias `time`;
- **SettingsPlugin** — `/settings` (or the main-menu button) opens the settings screen as a new navigation message (`navigation: true`): the active language and one button per supported language (the current one marked with `✓ `); pressing `settings:language:en|ru` stores the language and confirms the change in the language that just became active. Button answers edit the screen in place (`editLast: true`, `navigation: true`), so the settings screen lives in a single bot bubble and carries the automatic main-menu button; `/settings` itself stays a new message. The whole `settings:language:` payload namespace belongs to this plugin, so a button carrying a code outside the supported set (`settings:language:de`, an empty code, a list of codes) answers with a refusal naming the code and the available languages, written in the language that stayed active, and the stored language is left untouched; the refusal is also an in-place navigation reply. Payloads of other namespaces (`ping`, `presets:123`, `settings:lang:en`) are not claimed and stay silent.
- **TaxiPlugin** — `/taxi` (or the main-menu button) drives the taxi ordering wizard; its screens are navigation replies (`navigation: true`) with the automatic main-menu button, while terminal replies stay plain strings. See [Taxi Ordering](#taxi-ordering) below.

The user time zone is stored on the `User` row (`timezone`, nullable). The frontend syncs the browser time zone automatically after login/session restore via `PATCH /api/v1/auth/me`; the value can also be updated manually with the same endpoint.

The active language is stored on the same row (`language`, enum `en`/`ru`, default `en` — existing rows got it from the migration default). It is returned by `GET /auth/me`, `POST /auth/login` and `POST /auth/register` and can be updated either via `PATCH /api/v1/auth/me` or by pressing a language button in the `SettingsPlugin` chat screen.

To add a new plugin (full checklist in [`.agents/skills/bot-plugin-menu/SKILL.md`](../.agents/skills/bot-plugin-menu/SKILL.md)): create a folder `backend/src/domain/plugins/<name>/` holding the class implementing `BotPlugin` (+ its unit spec; a service used only by this plugin lives in the same folder), declare its `menu` item (`title` on `en`/`ru` + `open` returning the start screen in any state), register it as a plain provider in `AppModule` and add it to the `inject` list of the `BOT_PLUGINS` factory (order = priority and main-menu button order), mark navigation screens with `navigation: true` (and `editLast: true` when they rewrite the previous bot message) while keeping terminal replies plain strings without flags, never add a manual `menu:home` button or `menu:*` payloads (the dispatcher core owns them and appends the back button automatically), fit the whole keyboard including the automatic menu button into the 12-button `buttonsSchema` cap with Telegram-safe `callbackData` (≤ 64 bytes), localize strings on `en`/`ru`, and cover its behavior with unit and e2e tests (menu declaration, localized titles, `open`, navigation flags, terminal replies without the menu button).

### Reliable delivery across restarts

Plugin dispatch is crash-safe — the server may be restarted at any moment (dev watch, deploys, worker crashes) without losing messages or interrupting processing:

- **Acceptance is atomic**: `ChatService.sendMessage` creates the user message and its dispatch task (`BotPluginTask`, outbox table with status `PENDING`/`PROCESSING`/`DONE`) in one DB transaction, so a persisted message can never exist without its task and a failed send can be retried safely.
- **Completion is atomic**: the dispatcher claims the task (`PENDING → PROCESSING` via a conditional update — safe in prod cluster mode) and commits the `BOT` reply together with the `DONE` status in one transaction, so a message gets at most one reply.
- **Recovery**: on startup and every 30 seconds `BotPluginsService` sweeps for work left unfinished by a restart: tasks stuck in `PROCESSING` older than 60 s are reopened, then every `PENDING` task is dispatched through the regular path (the reply goes to the DB and the SSE stream). A message sent right before a restart gets its reply shortly after the app is back — no user action needed.
- **Frontend**: when the chat SSE stream reconnects, the chat reloads the history, so replies delivered while the client was disconnected appear without a page reload.

A plugin error closes the task without a reply (isolation contract — a permanently failing plugin is not retried); only infrastructure failures (e.g. a failed reply transaction) are retried by the sweep.

## Inline Keyboard Buttons

Bot replies can carry a small inline keyboard — a horizontal strip of tappable buttons rendered under the message bubble. The operator composes the keyboard in the mock-bot console; the user taps a button in `/chat`; the press is captured server-side for the operator but never echoed back into the user's own chat.

### Message snapshot

Each `Message` row stores its keyboard as a `Json` column (`buttons`) alongside the text (`content`) and a `kind` flag:

```prisma
enum MessageKind { TEXT  BUTTON }

model Message {
  kind    MessageKind @default(TEXT)
  content String
  buttons Json?
}
```

`buttons` is a **snapshot**, not a live reference to a preset — deleting or editing a preset does not rewrite the buttons on messages that were already sent. `Message.buttons` is serialised as `KeyboardButtonDto[]` (`{ title, callbackData }`) or `null` when the message has no keyboard.

Validation goes through the Zod schema in `backend/src/schemas/buttons.schema.ts`: limits `MAX_BUTTONS = 12` and `MAX_TITLE_LENGTH = 64` come from `backend/src/constants/buttons.constants.ts`, the per-button callback length `MAX_CALLBACK_LENGTH = 256` from `constants/chat.constants.ts`. Every producer parses through the same schema — `MockBotService.replyAsBot`, `ButtonPresetsService` and the plugin dispatcher run `parseOrThrow(buttonsSchema, ...)`; a pressed button's `callbackData` is validated by `parseOrThrow(callbackDataSchema, ...)` in `ChatService.submitButtonCallback` (`CHAT_CALLBACK_EMPTY` / `CHAT_CALLBACK_TOO_LONG`). The `maxLength` hints on the DTOs are Swagger-only and enforce nothing.

### Operator reply

`POST /api/v1/mock-bot/conversations/:userId/messages` accepts `{ content?, buttons?, replyToMessageId? }` and is valid as long as **at least one** of content/buttons is non-empty after trimming — a buttons-only reply with empty text is allowed (`content` is persisted as `''`). The reply is stored with `kind: TEXT` and the validated `buttons` array; the resulting `ChatEvent` is published to the bus with the same `buttons` payload so the user's SSE stream and the operator's console stream render the keyboard without a refetch.

With `replyToMessageId` the reply is **linked to a USER message** (self-relation `Message.replyToId`, design D1 — a reference, not a copy; the quote subset `{ id, senderRole, content }` is joined at read time). The target is validated **before** anything is written, so an invalid request never leaves an empty conversation behind. The reply carries the quote in its DTO and SSE event (`replyTo`), and the user's chat renders it as a visual quote above the reply text.

### Reply delivery routing (design D3)

Every bot reply — operator reply with or without a quote, plugin reply — resolves its delivery context from **the message it responds to**:

- **Quoted reply** → the channel of the quoted target message;
- **Plain operator reply** → the channel of the conversation's last USER message (`findFirst` by `senderRole USER`, newest first);
- **Plugin reply** → the channel of the message that triggered it (`ChatService.dispatchToPlugins` passes the trigger's snapshot);
- **No user messages at all** → the active binding itself is the context (previous behavior).

`MessageChannelService.resolveDelivery(contextChannel, owner)` then applies the binding gate: a `TELEGRAM` context + active binding delivers to Telegram (snapshot `TELEGRAM`, meaning **web + Telegram**), anything else stays web-only (`WEB`). The bridge forwards only events whose `channel` snapshot is `TELEGRAM`, so the snapshot and the actual delivery cannot drift apart; a quoted reply to a Telegram target additionally carries `reply_to_message_id` (the target's `telegramMessageId` snapshot) with a one-shot fallback without the parameter if Telegram rejects the reference.

`GET /api/v1/mock-bot/conversations/:userId/messages` always returns every message — TEXT and BUTTON — because the operator needs to see which buttons the user pressed. `GET /api/v1/chat/messages` and `GET /api/v1/chat/stream` do the opposite for the user: `ChatService` filters out `kind: BUTTON` in `getHistory`, and `streamEvents` drops BUTTON events before mapping them to `ChatStreamEventDto` — this is the "no echo" rule.

### Button press (no echo, opt-in plugins)

`POST /api/v1/chat/button-callbacks` with `{ callbackData }` upserts the conversation and writes a `Message { senderRole: USER, kind: BUTTON, content: <callbackData> }` **together with its `BotPluginTask` in one transaction** — the same crash-safe acceptance path as a typed message — then publishes a `ChatEvent` with `kind: BUTTON` and runs the plugin dispatcher with `kind: 'BUTTON'`. A dispatch error is caught and logged, so the click itself always returns `201`.

Only plugins that declare `handlesCallbacks = true` are offered a button payload, so `ping` written into a button's `callbackData` still _does not_ trigger the PingPong reply — the payload never reaches a plugin without the opt-in. `SettingsPlugin` is the opted-in example: `settings:language:ru` switches the stored language and answers with a confirmation, `settings:language:de` answers with a refusal and changes nothing.

Whatever the plugin decides travels the same way as any other reply, never inside the click response: the dispatcher persists a `BOT` message in the transaction that closes the `BotPluginTask` and publishes it to the bus, so the client picks it up over SSE (and the recovery sweep replays it if the process died in between). That is why the click endpoint cannot report a plugin error — a plugin exception is logged and closes the task without a message, while an intentional refusal is a reply.

The response is the persisted callback message DTO; the frontend chat calls `sendButtonCallback` and discards the result (a plugin confirmation arrives as an ordinary `BOT` message over SSE), so the user's bubble list never grows from a click. The operator's `/mock-bot` stream does receive the event and shows the pressed `callbackData` as a USER message.

### Button presets

`ButtonPreset` (`backend/prisma/schema.prisma`) names a reusable keyboard for the operator: `{ id, name, buttons Json, ownerId → User (onDelete: Cascade) }`, table `button_presets`. CRUD lives in `ButtonPresetsService`/`ButtonPresetsController` (`/api/v1/mock-bot/presets`) behind `ApiKeyGuard` + `AdminGuard`. Every read/write is scoped by `ownerId` — `update`/`remove` use conditional `updateMany`/`deleteMany` with `{ id, ownerId }` and raise `NotFoundException` when the count is 0, so a foreign preset id is indistinguishable from a missing one. Presets never touch messages: they are only a source for the composer's draft keyboard.

To exercise owner isolation in tests, register a second account via `POST /api/v1/auth/register` (the response carries both `user` and its `apiKey`), then promote it with `PATCH /api/v1/admin/users/:id { "role": "ADMIN" }` — do not mint an additional key through `ApiKeyService.createForUser` for the mock caller, otherwise both "admins" resolve to the same owner row.

## Message Channel Snapshot

Every persisted message carries a **channel snapshot** describing where it actually travelled at write time. The meaning depends on `senderRole`:

- `USER` message → `channel` is the **source**: `WEB` for the web chat, `TELEGRAM` for a bound Telegram chat.
- `BOT` message → `channel` is the **delivery**: `WEB` when the reply only landed in the web chat (mock target), `TELEGRAM` when the bridge forwarded it to the user's Telegram chat.

```prisma
enum MessageChannel { WEB  TELEGRAM }

model Message {
  kind          MessageKind     @default(TEXT)
  content       String
  buttons       Json?
  channel       MessageChannel? // USER = source, BOT = delivery; null = legacy
  botName       String?         // Telegram bot that carried the message
  operatorEmail String?         // admin who replied from the console
}
```

Semantics:

- **`channel = null`** — the row predates the snapshot (legacy message); clients render it without a channel badge.
- **`botName`** — name of the Telegram bot that carried the message, captured at write time; `null` for web-chat-only paths.
- **`operatorEmail`** — set only on console replies (`POST /api/v1/mock-bot/conversations/:userId/messages`) from the authenticated admin; user messages and plugin replies keep it `null`.
- **Single delivery resolver** — `MessageChannelService.resolveDelivery(contextChannel, owner)`
  ([`src/domain/services/message-channel.service.ts`](src/domain/services/message-channel.service.ts))
  applies the same gate as the outgoing Telegram bridge (`telegramBotId` set,
  `telegramChatId` non-empty, `bot.isActive`) **on top of the reply's context
  channel** (design D3): only a `TELEGRAM` context with an active binding
  delivers to Telegram; a `WEB` context stays web-only even when bound; a
  `null` context falls back to the binding. The legacy owner-only form
  (`resolveDelivery(owner)`) is kept for callers without a message context.
  `MockBotService.replyAsBot` and `BotPluginsService.dispatchAndReply` persist
  the returned snapshot in the same row as the reply, and the bridge forwards
  only events whose snapshot is `TELEGRAM`, so a persisted snapshot and an
  actual bridge delivery cannot drift apart.
- **`telegramMessageId`** — snapshot of the Telegram `message_id` on inbound
  messages received via the bridge (typed text and, when available, button
  callbacks); `null` for web messages and legacy rows. A quoted reply to such
  a message is sent with `reply_to_message_id` (native Telegram quote).
- **`replyToId`** — optional self-relation linking a BOT reply to the USER
  message it quotes (console "Reply" action); joined at read time as the
  `replyTo` subset, `SetNull` if the target ever disappears.
- **`deliveredTo`** — derived (never stored) channels list in
  `ChatMessageDto`/`ChatStreamEventDto`/`MockBotStreamEventDto`:
  a USER message carries the single channel it was written from; a BOT reply
  snapshot of `TELEGRAM` expands to `['WEB', 'TELEGRAM']`, anything else to
  `['WEB']` (see `deriveDeliveredTo` in `message-channel.service.ts`).
- **API contract** — `ChatMessageDto`, `ChatStreamEventDto` and
  `MockBotStreamEventDto` expose `channel`, `botName`, `operatorEmail`,
  `replyTo` and `deliveredTo`;
  `ConversationSummaryDto` exposes `lastMessageChannel` for the conversation
  list preview. Snapshot fields are nullable; `deliveredTo` always has at
  least `WEB`.

How the console and the user chat render this snapshot (badges, sender labels,
identity colors) is described in [`../frontend/README.md`](../frontend/README.md).

## Telegram Bots

Real Telegram Bot API integration via [grammY](https://grammy.dev). Each bot is owned by an ADMIN, stores its token (masked in responses), and receives updates either by webhook (default) or by long polling, depending on `TELEGRAM_RECEIVE_MODE`.

### Endpoints (requires ADMIN role)

- `GET /api/v1/telegram/bots` — List the calling admin's bots (tokens masked)
- `POST /api/v1/telegram/bots` — Create a bot (body: `{ name, botToken, botUsername?, pluginType?, isLoginActive?, settings?, isActive? }`, 201)
- `GET /api/v1/telegram/bots/:id` — Read a single caller-owned bot (foreign/missing → 404)
- `PATCH /api/v1/telegram/bots/:id` — Update bot fields (partial body; foreign/missing → 404)
- `DELETE /api/v1/telegram/bots/:id` — Delete a caller-owned bot (204; webhook best-effort unregistered)

### Key behaviours

- **Owner-scope**: every read/write is scoped by `ownerId`; a foreign bot id is indistinguishable from a missing one (404).
- **Token masking**: `botToken` is stored verbatim but only returned as `first6…last4`; the per-bot `webhookSecret` is never surfaced in DTOs.
- **Settings**: arbitrary JSON object (`settings: { ... }`) stored/returned as-is; `null` clears it.
- **isActive toggle**: handled through the regular `PATCH` endpoint.
- **Plugin types and login-active bot**: `pluginType` is `CHAT` (default), `AUTH` (Telegram login bot) or `MIXED` (serves both chat and Telegram login). Only an active `AUTH` or `MIXED` bot with a non-empty `botUsername` can set `isLoginActive: true` (`400` otherwise, nothing changes). Enabling is transactional: every other bot is reset to `isLoginActive: false`. Disabling the bot, switching its type to `CHAT` or clearing `botUsername` auto-resets `isLoginActive` to `false`.
- **Receive mode** (`TELEGRAM_RECEIVE_MODE`): `webhook` (default) or `polling`. Webhooks remain fully supported; polling pulls updates through `getUpdates` using the same `TELEGRAM_PROXY_URL` proxy as outgoing Bot API calls, so it works when inbound Telegram connections are blocked.
- **Webhook lifecycle** (`TelegramWebhookService`): on app start, best-effort `setWebhook` for all active bots; on create/update/enable → set, on disable → delete, on delete → unregister. Errors are logged, never thrown. When `TELEGRAM_WEBHOOK_BASE_URL` is empty, registration is skipped with a warning. In `polling` mode webhook registration is skipped and lifecycle calls are delegated to `TelegramPollingService`.
- **Polling lifecycle** (`TelegramPollingService`): in `polling` mode, active bots call `deleteWebhook` (preserving pending updates) and then run the `getUpdates` loop; on disable/delete the loop stops and the webhook is removed. Errors are logged and retried, never thrown.
- **Environment**: `TELEGRAM_RECEIVE_MODE` (`webhook` | `polling`), `TELEGRAM_WEBHOOK_BASE_URL` (public HTTPS origin for webhook mode; e.g. `https://your-domain.com` → `https://your-domain.com/api/telegram/webhook/<botId>`), `TELEGRAM_PROXY_URL` (optional proxy for all Bot API requests, including polling).

### Target assignment & deep-link binding

Each user has a **transport target**: either a Telegram bot (identified by `telegramBotId` on the User row) or the mock-server (`telegramBotId = null`). An admin assigns or resets the target:

- `PUT /api/v1/admin/users/:id/telegram-target` — body `{ telegramBotId: string | null }` (requires ADMIN). Assigning a foreign or nonexistent bot → `404`. Target changes never clear `telegramChatId`: an existing chat binding is preserved and can only be rebound to a different chat id via the `/start <token>` deep-link flow.

Once a user's target is a bot, the user obtains a one-time **deep-link** to start the Telegram conversation:

- `POST /api/v1/telegram/launch` — (requires authenticated user with a bot target). Returns `{ url, token }` where `url` is `https://t.me/<botUsername>?start=<token>`. Returns `400` when target is mock-server or the bot has no `botUsername`.

The **transport gate** (`ChatService.assertTransportActive`): when the user's target bot exists and `isActive === false`, `POST /api/v1/chat/messages` and `POST /api/v1/chat/button-callbacks` return `409 Conflict` before persisting anything. Active bots and mock-server targets pass through normally (201).

### Telegram login (AUTH or MIXED bot)

The single active `AUTH` or `MIXED` bot (`isLoginActive: true`) can authorize users on the site without a password. A `MIXED` bot keeps serving regular chat while also acting as the login bot. Public endpoints (no API-key guard):

- `GET /api/v1/auth/telegram` — `{ enabled, botName, botUsername }`; `enabled` is `true` only when an active `AUTH` or `MIXED` bot with `isLoginActive: true` and a `botUsername` exists (`botName`/`botUsername` are `null` otherwise).
- `POST /api/v1/auth/telegram/sessions` — `201 { hash, url, botUsername, expiresAt }`; the raw 43-char `randomBytes(32).toString('base64url')` hash is returned once, only its SHA-256 digest is stored, the session lives 10 minutes and `url` is `https://t.me/<botUsername>?start=<hash>`. `400` when no active login bot is configured.
- `GET /api/v1/auth/telegram/sessions/:hash` — `200 { status, apiKey? }`: `PENDING` before confirmation; the first poll after confirmation atomically flips `CONFIRMED → CONSUMED` and returns the API key secret once; later polls return `CONSUMED` without a key; expired sessions return computed `EXPIRED`; an unknown hash is `404`.

`TelegramAuthPlugin` (`domain/plugins/auth/telegram-auth.plugin.ts`) handles updates of `AUTH` bots routed by `TelegramBridgeService` after the usual webhook-secret and `isActive` checks: `/start <hash>` confirms the session in one transaction through `TelegramLoginService.confirmLogin` (session `PENDING → CONFIRMED`, find-or-create `TelegramAuthIdentity` and an active `USER` with synthetic e-mail `telegram-<id>@telegram.local`, issue API key `Telegram login`, bind the chat only when the user has no Telegram target yet) and replies with success/error. Any other text, `/start` without a hash or a callback press gets a short hint, `answerCallbackQuery` is acknowledged, and neither `ChatService` nor `BOT_PLUGINS` is involved. For `MIXED` bots the chat bridge handles regular text and callbacks as usual, while `/start <payload>` first tries the chat binding token and, if it is not a valid binding token, delegates the update to `TelegramAuthPlugin` (login hash confirmation or the auth hint). Replies are best-effort with a 3 s timeout (`AUTH_REPLY_TIMEOUT_MS`), so a Telegram delivery failure never rolls back a confirmed login. Bot senders are cached in the shared `TelegramSenderRegistry` used by both the bridge and the auth plugin. The public login endpoints currently have no rate limiting (tracked in the backlog: short-lived one-time 256-bit hashes).

### Bridge behaviour

- `/start <token>` from an unbound chat binds it via `TelegramBindingService.consumeToken` and then sends the **main menu** (`ChatService.sendStartMenu(user, { channel: 'TELEGRAM', botName })`), persisted with the localized description and plugin buttons and forwarded to Telegram by the outgoing subscription — the old plain «Chat linked successfully!» text is gone. An invalid or expired token answers with `⚠️ Invalid or expired token.` and sends no menu. For `MIXED` bots a payload that is not a valid binding token is delegated to the `AUTH` update handler, so the same `/start <hash>` deep-link confirms Telegram login.
- A plain `/start` (or any other text) from a bound chat goes through the regular outbox path and the plugin dispatcher, so `/start` creates the same main-menu message and delivers it with its inline buttons.
- In-place edits (`edited: true`) go through `editMessageText` on the stored `telegramMessageId`; a Telegram `message is not modified` rejection is treated as a successful edit (no duplicate fallback message), while any other rejection falls back to a fresh message and backfills the new id.

## Taxi Ordering

The taxi domain has two halves: an **admin REST API** for dictionaries, the price matrix and orders (all behind `ApiKeyGuard` + `AdminGuard`), and the **chat wizard plugin** (`TaxiPlugin`) that walks a user through ordering over the regular chat pipeline. The operator UI for all of it is the `/taxi` section of the frontend (see [`../frontend/README.md`](../frontend/README.md)).

### Admin endpoints (requires ADMIN role)

- `GET|POST|PATCH|DELETE /api/v1/taxi/cities` — route cities with `distanceKm` (kilometrage that drives the price auto-calc), `isActive` and `sortOrder`; names are unique (409 on duplicates). A city referenced by submitted orders cannot be deleted (400); wizard drafts referencing it are deleted instead.
- `GET|POST|PATCH|DELETE /api/v1/taxi/services` — extra services with `surcharge` and the `isCarFeature` flag (feature services demand car equipment, see auto-assignment below).
- `GET|POST|PATCH|DELETE /api/v1/taxi/dynamic-steps` — wizard step definitions (`title`, `affectsCarMatching` — whether the chosen option filters the car auto-assignment, `isActive`, `sortOrder`); system steps (`SLOT`/`PAX`) answer 409 on DELETE but stay editable. `GET|POST /api/v1/taxi/dynamic-steps/:id/options` and `PATCH|DELETE /api/v1/taxi/dynamic-options/:id` — options of a step; a positive `value` is required only on the system PAX step (the passenger count), on regular steps it is ignored and stays null.
- `GET|POST|PATCH|DELETE /api/v1/taxi/drivers` and `GET|POST|PATCH|DELETE /api/v1/taxi/drivers/:driverId/cars` — drivers with nested cars; a car has a unique `plate`, a required `seats` capacity and `features` (m-n to `isCarFeature` services). Deleting a driver cascades to his cars; a car or driver holding a NEW/CONFIRMED order cannot be deleted.
- `GET /api/v1/taxi/price-matrix` — the full matrix with city names; `PUT /api/v1/taxi/price-matrix/:fromCityId/:toCityId` — upsert one pair (rows are stored normalized `fromCityId < toCityId`, so prices are symmetric by construction); `POST /api/v1/taxi/price-matrix/auto-calc` — derive prices from the cities' `distanceKm` (400 while fewer than two cities exist).
- `GET /api/v1/taxi/orders?status=…` — order list with the passenger, route, prices and the service/car snapshots; the default filter is `NEW`+`CONFIRMED` (`DRAFT` wizard rows never leak), a single explicit status can be requested instead. `PATCH /api/v1/taxi/orders/:id` — status change (enum-validated); `COMPLETED`/`CANCELLED` release the assigned car.

### Chat wizard (`TaxiPlugin`)

`/taxi` starts — or resumes — a wizard stored as a `DRAFT` `TaxiOrder` row (the string `draftStep` is the cursor: `'from' | 'to' | 'dyn:<stepId>' | 'svc' | 'confirm'`), so a half-finished order survives restarts and a repeated `/taxi` continues from the saved step. The plugin claims `/taxi` and the whole `taxi:` callback namespace (`handlesCallbacks = true`). The **active sequence is computed on every render**: departure city → destination → the admin-defined dynamic steps that are active and hold at least one active option (`taxi/dynamic-steps` above; a step without options is as unpassable as a disabled one) → extra services (optional) → confirmation — so admin edits apply mid-flight and the «Step N/M» numbering follows the sequence (a dynamic step's title is admin content, rendered verbatim on every language). A cursor whose step was deleted or deactivated re-anchors on the next render: to the first unanswered dynamic step, or to the services screen when all remaining ones are answered. List steps are **paginated** at 7 items per page with «Back»/«Next» navigation (`taxi:page:<n>`, out-of-range pages are clamped): the 7 items plus «Назад»/«Далее» + «Готово» + «Отмена» + the automatic main-menu button stay within the 12-button cap of the inline keyboard. An option press is `taxi:opt:<optionId>` (fits the Telegram 64-byte callback cap with a full cuid); the answer is upserted into the draft's `dynamicChoices` JSON and the legacy `passengerCount`/`departureSlotLabel` mirrors re-derive from the kept choices (the PAX option's `value`, the SLOT option's `label`). Stale presses — another step, a deactivated step/option, legacy `taxi:slot`/`taxi:pax` payloads — answer with the "wizard is not active" reply without any state change.

On **Confirm** the plugin computes the route price from the price matrix, adds service surcharges and assigns a car in one transaction; the row flips to `NEW` and stores an immutable snapshot (city names, the dynamic answers as `{ stepId, stepTitle, optionId, optionLabel }`, the `departureSlotLabel`/`passengerCount` mirrors taken from the live choices at that moment, services with surcharges, car, prices) that later dictionary or step edits never rewrite. Two refusals are replies that keep the draft for a retry:

- **No price** for the route pair — returned when the confirmation screen is rendered (so an unpriced route never even shows the confirm button), and again on every `/taxi` resume and «Confirm» press;
- **No free car** matching the request (capacity, equipment or body color) — the draft stays at the confirmation step; pressing «Confirm» again after the busy car is freed completes the order.

`taxi:cancel` deletes the draft; stale payloads (draft gone or already submitted) answer with the "wizard is not active" reply instead of throwing.

**Edit-in-place, navigation and «Back».** Every wizard screen (`/taxi` entry, step transitions, page navigation, service toggles, «Done» and the confirmation screen) is marked with `navigation: true`, so the dispatcher appends the «Перейти в главное меню» button; step transitions, page navigation, service toggles and «Done» additionally return `editLast: true`, so the whole wizard lives in a single bot bubble that is rewritten as the user walks through it; clients replace the bubble instead of adding one (`edited` + `messageId` on the SSE event). Terminal replies — both refusals, "wizard is not active", `taxi:cancel` — stay plain strings sent as **new** messages without the menu button; a fresh `/taxi` is also a new message (no `editLast`), but as a navigation screen it carries the menu button. Delivered to Telegram, an edit goes through `editMessageText` on the stored `message_id` of that bot row (fallback: a fresh message; Telegram's `message is not modified` reply counts as a successful edit, not a failure). Every page of steps ≥ 2 also carries «Back»: on a page > 1 it shows the previous portion (`taxi:page:<n-1>`), on page 1 it rolls the cursor back one entry of the active sequence (`taxi:back`) — returning to a dynamic step clears its answer (the user re-picks it), returning to a fixed step keeps the saved fields; re-picking a value at any step clears everything below it (a new departure clears the destination, all dynamic answers and services, a new destination clears the dynamic answers and services, a re-picked dynamic option clears the lower dynamic answers and services). Step 1 renders no «Back».

### Car auto-assignment

`TaxiCarAssignmentService.findFreeCar` picks the car for a confirmed order:

- both the car and its driver are active;
- `seats >= passengerCount` — the filter is skipped when no live passenger-count answer exists (the system PAX step is disabled or its chosen option is off);
- an optional exact match on the body `color` coming from a step flagged `affectsCarMatching`; a car without a color never matches;
- the car must provide **every** requested `isCarFeature` service;
- "free" means no `NEW`/`CONFIRMED` order holds the car (`TAXI_CAR_BUSY_STATUSES`) — `COMPLETED`/`CANCELLED` orders release it automatically, no extra bookkeeping;
- best-fit: the smallest sufficient `seats` wins, ties broken by earlier creation.

### Seeding

`SeedService` seeds the default taxi dictionaries on startup **only when the table is empty** (7 cities with kilometrage, 9 extra services, the three dynamic wizard steps: «Время выезда» with 4 departure times, «Количество человек» with counts 1–4, «Выбор цвета машины» with 3 colors): a restart never duplicates or rewrites rows, and admin edits survive. E2E specs use the seeds read-only.

Unit tests live next to the services and the plugin; e2e coverage is split into `backend/test/taxi-admin.e2e-spec.ts` (admin CRUD, matrix auto-calc, orders) and `backend/test/taxi-wizard.e2e-spec.ts` (SSE/history delivery, draft resume, both refusals, the busy/free assignment cycle, edit-in-place, back navigation).

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

### E2E conventions

E2E specs (`backend/test/*.e2e-spec.ts`) run against a live backend on
`:3000`, use the OpenAPI SDK generated under `backend/test/generated/client`,
and prepare fixtures **only** through HTTP endpoints (no direct Prisma
access). Full rules are captured in the project skill
[`.agents/skills/e2e-fixture-hygiene/SKILL.md`](../.agents/skills/e2e-fixture-hygiene/SKILL.md).

The single most important rule: **the seeded admin (`admin@kaufman.bot`) is
a real operator account, not a test fixture.** Test cleanup must never
enumerate or delete rows owned by the seeded key. Every operator-side CRUD
(button presets, chat messages, API keys, etc.) runs behind a **test-spawned
ADMIN** obtained via `POST /auth/register` + `PATCH /admin/users/:id`
`{ role: 'ADMIN' }`. The seeded admin key is used only for
`registerAccount`, `removeAccountAsAdmin(id)` on test-created ids, and
role-promotion — nothing else.

Pre-commit self-check:

```bash
# From backend/
grep -RnE 'admin\.sdk\.[a-zA-Z]+(Remove|Delete|Update|Create)V1' test/*.e2e-spec.ts
```

Legitimate hits: `adminUsersControllerUpdateV1` (promote in `spawnAdmin`) and
`adminUsersControllerRemoveV1` (either the self-delete negative test or a
remove whose id was returned by an earlier `admin.registerAccount(...)` in
the same spec). Anything else is a bug.

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observer](https://observer.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
