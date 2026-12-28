# Design

## Context

См. `proposal.md — Why` и дельта-спецификации `specs/telegram-login`, `specs/telegram-bots`, `specs/telegram-message-bridge`.

Текущее состояние, которое определяет подход:

- Аутентификация сайта построена на API-ключах: `AuthController` (`/api/v1/auth/register|login|me`) и `SessionService` на фронтенде; `ApiKeysService.createForUser` создаёт секрет и хранит его в `ApiKey.key`.
- `TelegramBot` (`telegram_bots`) принадлежит ADMIN-владельцу, CRUD живёт в `TelegramBotsService` / `telegram-bots.controller.ts`; `webhookSecret` никогда не отдаётся наружу, `isActive` управляет обработкой вебхука.
- `TelegramBridgeService` — единая точка входа обновлений Telegram: проверяет `x-telegram-bot-api-secret-token` и `isActive`, далее обрабатывает `/start <token>` через `TelegramBindingService`, обычный текст и callback — через `ChatService`/`BOT_PLUGINS`, а исходящие сообщения с каналом `TELEGRAM` пересылает в Telegram через кэшированные grammy-сендеры (`createSender`).
- В проекте жёстко закреплены правила: изменения схемы только через Prisma-миграции; доменные ошибки только через `ValidationError`/`NotFoundError` и пары `ERROR_CODES`/`ERROR_MESSAGES`; валидация входов через Zod-схемы в `backend/src/schemas/`; все провайдеры регистрируются вручную в `AppModule`; слой `crud/` не импортирует `domain/`; фронтенд — Angular standalone-компоненты с сигналами.

## Goals / Non-Goals

**Goals:**

- Ввести тип плагина бота (`CHAT`/`AUTH`/`MIXED`) как расширяемую ось маршрутизации обновлений Telegram и новый доменный плагин авторизации для `AUTH` (и login-команд `MIXED`).
- Гарантировать инвариант «не более одного активного бота для входа» на уровне БД-операций сервиса и атомарность подтверждения входа (сессия + пользователь + API-ключ).
- Дать публичный, не требующий API-ключа, но безопасный одноразовый обмен: браузерный хэш → подтверждение в Telegram → выдача ключа ровно один раз.
- Органично встроить кнопку входа в существующие навбар/страницу входа/админку без изменения текущего API-key входа.

**Non-Goals:**

- Привязка Telegram-входа к уже существующему аккаунту по e-mail или слияние аккаунтов.
- Управление сессиями/ключами из интерфейса профиля, отвязка Telegram-идентичности через UI.
- Ограничение частоты запросов (rate limiting) публичных эндпоинтов и фоновая очистка истёкших сессий (отмечается как риск/долг, не блокирует спецификацию).
- Рефакторинг существующей чат-логики `TelegramBridgeService` и набора `BOT_PLUGINS` (чат-плагины контента сообщений) — они остаются как есть.

## Decisions

### D1. Модель данных и миграция

Добавляем в `backend/prisma/schema.prisma`:

- enum `TelegramBotPluginType { CHAT AUTH MIXED }`;
- у `TelegramBot` поля `pluginType TelegramBotPluginType @default(CHAT)` и `isLoginActive Boolean @default(false)` + индекс `@@index([isLoginActive])`;
- enum `TelegramLoginSessionStatus { PENDING CONFIRMED CONSUMED }` (статус `EXPIRED` не хранится, а вычисляется по `expiresAt`, чтобы не плодить фоновые задачи);
- модель `TelegramLoginSession` (`id`, `hash` unique — хранится SHA-256 дайджест сырого хэша, `botId` → `TelegramBot` c `onDelete: Cascade`, `status`, `expiresAt`, `userId?`, `apiKeyId?`, `confirmedAt?`, `consumedAt?`, `createdAt`, индексы по `botId` и `expiresAt`);
- модель `TelegramAuthIdentity` (`id`, `telegramUserId` unique, `userId` → `User` c `onDelete: Cascade`, `createdAt`, индекс по `userId`) — связь Telegram-аккаунта с пользователем;
- обратные связи `User.telegramAuthIdentities`, `TelegramBot.loginSessions`, `ApiKey.loginSessions` (для `apiKeyId` с `onDelete: SetNull`).

Миграция создаётся только через `npx prisma migrate dev --name add_telegram_active_bot_login` из `backend/`, затем `prisma generate`. Значения по умолчанию (`CHAT`, `false`) обеспечивают корректное поведение существующих ботов без backfill-кода.

Альтернатива «отдельная таблица настроек плагина бота» отклонена: полей всего два, они участвуют в фильтрах и DTO бота, поэтому поля в `TelegramBot` проще и дешевле.

### D2. Инварианты `pluginType` и `isLoginActive` в `TelegramBotsService`

- Валидация `pluginType` и `isLoginActive` добавляется в Zod-схемы (`bot-plugin-type.schema.ts`, расширение `telegram-bots` DTO) с новыми кодами ошибок `TELEGRAM_BOT_PLUGIN_TYPE_INVALID` и `TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE`; тексты синхронно добавляются в `ERROR_MESSAGES`.
- Создание: по умолчанию `pluginType=CHAT`, `isLoginActive=false`. Если передан `isLoginActive=true`, проверяется эффективное состояние (AUTH или MIXED + `isActive=true` + непустой `botUsername`); при несоответствии — `ValidationError` (HTTP 400) до любых записей.
- Обновление: сервис читает принадлежащего бота (как сейчас, иначе 404), вычисляет итоговые значения полей. Если итоговое состояние не допускает активный вход (тип `CHAT`, `isActive=false`, пустой `botUsername`), `isLoginActive` принудительно сбрасывается в `false`. Если запрошено `isLoginActive=true`, а итоговое состояние неподходящее — `ValidationError` и никаких изменений.
- Включение активного входа выполняется в одной транзакции: `updateMany({ where: { isLoginActive: true, id: { not: id } }, data: { isLoginActive: false } })`, затем обновление целевого бота. Это гарантирует единственность активного бота при конкурентных запросах.
- Удаление активного бота не требует отдельного сброса: строка исчезает, а публичная конфигурация ищет только живого активного бота.
- Публичный выбор активного бота выносится в общий метод доменного сервиса (`TelegramLoginService` или порт, доступный без импорта domain из crud): `isLoginActive=true AND isActive=true AND pluginType IN (AUTH, MIXED) AND botUsername IS NOT NULL`. CRUD-контроллер обновляет вебхук через существующий порт `BOT_WEBHOOK_SYNC_PORT` без изменений.

Альтернатива «частичный уникальный индекс в PostgreSQL» отклонена: Prisma не описывает partial index декларативно, а транзакционный сброс проще тестировать и переносить.

### D3. Публичные эндпоинты входа через Telegram

Новый контроллер `TelegramLoginController` с префиксом `auth/telegram` (без API-key guard) и use-case сервис `TelegramLoginService` в `domain/`:

- `GET /api/v1/auth/telegram` → `200 { enabled, botName, botUsername }`; при отсутствии активного бота — `enabled: false`, остальные `null`.
- `POST /api/v1/auth/telegram/sessions` → `201 { hash, url, botUsername, expiresAt }`; если активный бот недоступен — `ValidationError(TELEGRAM_LOGIN_UNAVAILABLE)` (400). Тело запроса не требуется.
- `GET /api/v1/auth/telegram/sessions/:hash` → `200 { status, apiKey? }`; неизвестный/некорректный хэш — `NotFoundError(TELEGRAM_LOGIN_SESSION_NOT_FOUND)` (404). Статусы `PENDING | CONFIRMED | CONSUMED | EXPIRED`.

DTO размещаются в `domain/dto/telegram-login.dto.ts` с `@ApiProperty` (по правилу controller-dto-swagger), Swagger пересобирается при старте, SDK регенерируется `npm run generate:openapi-ts`. Публичные эндпоинты не возвращают 401, поэтому интерцептор фронтенда, вызывающий `session.expire()` на 401, не будет ложно разлогинивать пользователя.

### D4. Хэш, срок жизни и одноразовая выдача ключа

- Сырой хэш: `randomBytes(32).toString('base64url')` (43 символа, укладывается в лимит Telegram `start`-параметра 64 байта и допустимый алфавит). В БД пишется только `sha256(raw)` hex; все поиски идут по дайджесту, сырой хэш не логируется.
- TTL сессии — 10 минут (константа рядом с `TOKEN_TTL_MINUTES` binding-сервиса, удовлетворяет «не более 15 минут»).
- Создание сессии привязывает её к id и username активного бота на момент создания.
- Опрос: если `expiresAt <= now` и статус не `CONSUMED` — возвращается `EXPIRED` без ключа. Если статус `CONFIRMED`, атомарный `updateMany({ where: { hash, status: CONFIRMED }, data: { status: CONSUMED, consumedAt: now } })`: только запрос с `count === 1` получает `CONFIRMED` и секрет `apiKey` (из `ApiKey` по `apiKeyId`), остальные — `CONSUMED` без ключа. Это исключает двойную выдачу при параллельных опросах.

### D5. Подтверждение входа и создание пользователя

Подтверждение выполняется в `TelegramLoginService.confirmLogin(botId, rawHash, telegramUserId, chatId)`:

1. В транзакции `updateMany` по сессии с условиями `hash = sha256(raw)`, `botId`, `status = PENDING`, `expiresAt > now` переводит её в `CONFIRMED` с `confirmedAt`. Если `count === 0` — транзакция прерывается доменной ошибкой (для ответа бота: неверный/чужой/использованный/истёкший хэш различаются только текстом, данные не меняются).
2. В той же транзакции ищется `TelegramAuthIdentity` по `telegramUserId`. Если найдена — берётся её пользователь; если пользователь неактивен, подтверждение отклоняется (сессия откатывается в `PENDING`).
3. Если идентичности нет — создаётся `User` с `role: USER`, `isActive: true`, e-mail `telegram-<telegramUserId>@telegram.local`, пароль `hashPassword(randomBytes(32).toString('hex'))` (пользователю не раскрывается), затем `TelegramAuthIdentity`.
4. Выпускается новый API-ключ с именем `Telegram login` (константа в `auth.constants.ts`). Чтобы ключ создавался в той же транзакции, `ApiKeysService.createForUser` получает необязательный параметр `tx?: Prisma.TransactionClient` (по умолчанию `this.prisma`) — обратно совместимое расширение.
5. Привязка чата: если у пользователя `telegramBotId === null`, выставляются `telegramBotId = botId` и `telegramChatId = chatId`; если цель уже назначена (в том числе другой бот), поля не меняются.
6. В сессию записываются `userId` и `apiKeyId`.

Любой сбой внутри транзакции откатывает и сессию, и пользователя; повторная команда `/start <хэш>` может быть успешной, если сессия ещё не истекла. Возможная гонка двух первых подтверждений одного Telegram-аккаунта ограничивается unique-ограничением `telegramUserId` — проигравшая транзакция откатывается.

### D6. Плагин типа AUTH, MIXED и маршрутизация в `TelegramBridgeService`

- `TelegramBridgeService.handleUpdate` после проверки секрета и `isActive` читает также `pluginType`. Для `AUTH` вызов передаётся в новый доменный плагин `TelegramAuthPlugin` (`domain/plugins/auth/telegram-auth.plugin.ts`), для `CHAT` выполняется существующая логика сообщений/callback без изменений. Для `MIXED` обновление обрабатывает чат-мост, но `/start <payload>`, не являющийся валидным токеном привязки чата, делегируется обработчику `AUTH` (`TelegramAuthPlugin`).
- `TelegramAuthPlugin` реализует небольшой интерфейс обработчика обновлений типа бота (`pluginType: AUTH`, метод `handle(ctx)` с `botId`, `botToken`, `botName`, `update`). Для `CHAT` роль обработчика продолжает играть сам bridge: вынос стабильной чат-логики в отдельный класс не делаем, чтобы не двигать тысячи строк проверенного кода и его тесты. Список обработчиков подключается через отдельный токен (по аналогии с `BOT_PLUGINS`) на случай будущих типов. Существующие `BOT_PLUGINS` остаются плагинами контента чата и к типам бота отношения не имеют.
- Внутри `TelegramAuthPlugin`: `/start <payload>` (payload непустой) → `TelegramLoginService.confirmLogin` → ответ в чат success/error; любой другой текст или `/start` без хэша → короткая подсказка про вход через сайт; callback_query → `answerCallbackQuery` (best effort) и подсказка. Чат-сервис, `ChatService`/`sendMessage` и `BOT_PLUGINS` не вызываются.
- Отправка ответов выносится в общий сервис `TelegramSenderRegistry` (кэш и `createSender` из `TelegramBridgeService` переносятся туда, bridge делегирует; текущие unit-тесты bridge, подменяющие `createSender`, адаптируются). Ответы бота авторизации отправляются best-effort: ошибка/таймаут отправки логируется и не откатывает уже подтверждённый вход; вебхук отвечает 200 после обработки. Для ограничения ожидания вебхука отправка ответа обёрнута коротким таймаутом.

### D7. Фронтенд: кнопка, ожидание и вход

- Новый `TelegramLoginService` (`frontend/src/app/domain/login/telegram-login.service.ts`) инкапсулирует вызовы публичных эндпоинтов, состояние `enabled/botName` (загружается один раз при инициализации приложения или при показе неавторизованной навигации, ошибка трактуется как `enabled=false`), состояние текущей попытки (`idle | waiting | error`), интервал опроса (~2 с) и жёсткий лимит ожидания по `expiresAt`.
- Навбар (`navbar.component.ts`): рядом с существующей ссылкой «Вход» в неавторизованном шаблоне добавляется кнопка «Войти с помощью Telegram» при `enabled && !isAuthenticated()`. На странице входа (`login.component.ts`) добавляется такая же кнопка и блок статуса ожидания/ошибки.
- Клик: `POST /auth/telegram/sessions`, открытие `url` в новой вкладке (`window.open(..., '_blank', 'noopener,noreferrer')`), переход в `waiting` (кнопка блокируется от повторного запуска). Опрос идёт до `CONFIRMED` с `apiKey`, `EXPIRED`, `CONSUMED`, ошибки или истечения локального таймера; при уничтожении компонента/выходе подписка и таймеры очищаются (`takeUntilDestroyed`/сигналы).
- При `CONFIRMED` с ключом вызывается существующий `SessionService.login(apiKey)` (он проверяет ключ через `POST /auth/login`, сохраняет его и обновляет профиль), затем навигация на `/chat`. При ошибке/истечении показывается понятное сообщение, пользователь остаётся неавторизованным; повторный клик создаёт новую сессию с новым хэшем.
- Админка Telegram-ботов: в интерфейс `TelegramBot` и форму/таблицу `telegram-bots-admin` добавляются `pluginType` (select `CHAT`/`AUTH`/`MIXED`) и `isLoginActive` (чекбокс/индикатор); после сохранения используется ответ бэкенда (сброшенный признак у других ботов виден после перезагрузки списка), ошибки бэкенда показываются в существующем механизме ошибок формы.

### D8. Тестирование и наблюдаемость

- Backend unit (vitest): инварианты `TelegramBotsService` (единственный активный, автосброс, отказ для неподходящих ботов), `TelegramLoginService` (TTL/expiry, одноразовая выдача ключа при конкурентном опросе, откат при ошибке, создание/переиспользование пользователя, сохранение чужой Telegram-цели), `TelegramAuthPlugin` (парсинг `/start`, подсказки, отсутствие вызовов чата при ошибках отправки), маршрутизация `TelegramBridgeService` по `pluginType`, синхронность `ERROR_CODES`/`ERROR_MESSAGES`.
- Backend e2e (vitest против живого бэкенда, SDK после регенерации): расширение `telegram-bots.e2e-spec.ts` на новые поля и правила; новый `telegram-login.e2e-spec.ts` на публичную конфигурацию, создание сессии, `PENDING`/`EXPIRED`/404 и полный сценарий подтверждения: тест читает `webhookSecret` только что созданного им AUTH-бота через Prisma-клиент (read-only, только test-spawned бот) и отправляет синтетический update на `/api/telegram/webhook/:botId`, затем проверяет `CONFIRMED` + рабочий `apiKey` и повторный `CONSUMED`. Созданные входом пользователи удаляются через разрешённый `admin.removeAccountAsAdmin`; данные засиженного админа не затрагиваются. Доставка ответа в Telegram в e2e не проверяется (unit-тесты с мок-сендером).
- Frontend Jest: `TelegramLoginService` (опрос, успех/истечение/ошибка, остановка), navbar/login компоненты (видимость кнопки по `enabled`, вызов потока входа), admin-компонент (поля и ошибка бэкенда).
- Документация обновляется в тех же задачах: `README.md` (возможность входа через Telegram), `docs/architecture.md` (типы плагинов ботов и поток входа), при необходимости `docs/testing.md`.

## Risks / Trade-offs

- **[Публичные эндпоинты без rate limiting]** Перебор/спам создания сессий и опроса → сессии короткоживущие и одноразовые, хэш 256-битный; ограничение частоты вынесено в бэклог, отмечается в документации.
- **[Ответ Telegram при подтверждении может не дойти]** Сеть/токен недоступны → подтверждение и выдача ключа не зависят от доставки ответа (best-effort с таймаутом), ошибка только логируется.
- **[Отправка ответа подвешивает вебхук]** grammy без таймаута → обёртка коротким таймаутом вокруг отправки в плагине авторизации.
- **[Накопление истёкших сессий]** Нет фоновой очистки → записи малы, индексы по `expiresAt`; при необходимости очистка добавится отдельно без изменения контрактов.
- **[Конкурентное подтверждение/опрос]** Двойная выдача ключа или дубль пользователя → статусные `updateMany` и unique-ограничения в транзакции, покрыто unit-тестами.
- **[Разделение `crud/` и `domain/`]** CRUD ботов должен знать про активного бота входа, но не импортировать domain → проверка инвариантов остаётся в `TelegramBotsService`, а публичный выбор активного бота живёт в `TelegramLoginService`; дублирования правил нет, так как CRUD проверяет поля бота, а домен — выборку для входа.
- **[Изменение `TelegramBridgeService` затрагивает стабильный чат-мост]** Регрессия для `CHAT` → маршрутизация добавляется после существующих проверок секрета/активности и только ветвит по `pluginType`; существующие e2e/unit тесты моста остаются обязательными к прохождению.

## Migration Plan

1. Применить Prisma-миграцию (новые enum/поля/таблицы); существующие боты автоматически получают `pluginType=CHAT`, `isLoginActive=false` — поведение не меняется.
2. Задеплоить бэкенд (эндпоинты, плагин, маршрутизация) и регенерировать Swagger/SDK.
3. Задеплоить фронтенд; кнопка входа не появляется, пока админ не создаст AUTH-бота, включит его и отметит активным для входа.
4. Откат: отключить активного бота для входа (`isLoginActive=false` или `isActive=false`) скрывает кнопку и блокирует создание сессий; откат кода безопасен, новые таблицы/поля остаются неиспользуемыми (миграция обратима стандартным `prisma migrate resolve`/down-миграцией при необходимости).

## Open Questions

Нет: все решения, влияющие на спецификации, контракты API и разбиение задач, приняты выше.
