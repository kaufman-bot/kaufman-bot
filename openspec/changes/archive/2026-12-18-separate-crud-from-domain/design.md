# Design

## Context

См. proposal.md — Why. Текущее состояние: на бэкенде три плоских папки `src/controllers/`, `src/services/`, `src/dto/` (всего ~40 файлов), валидация — в сервисах (глобального ValidationPipe нет), guard-пара `ApiKeyGuard + AdminGuard` повторяется на каждом админ-контроллере, `taxi-catalog.service.ts` держит собственные require*-хелперы и импортирует `TAXI_CAR_BUSY_STATUSES` из доменного `taxi-car-assignment.service.ts`. На фронтенде пять страниц `taxi-admin/` дублируют дословно одинаковые `pageStyles`, форму с `submitAttempted/submitting/formError` и computed-валидаторы; `taxi.service.ts` — god-сервис с семью повторяющимися блоками «сигналы + CRUD». E2E-тесты ходят по HTTP через сгенерированный SDK и раскладку файлов не видят; юнит-тесты колокационны (`*.spec.ts` рядом с исходником).

## Goals / Non-Goals

**Goals:**

- Физическая развилка `crud/` / `domain/` на бэкенде и фронтенде с правилом зависимостей.
- Дженериковый CRUD-стек: базовые классы бэкенда, data-source + грид + форма фронтенда.
- Перевод существующих CRUD-сущностей на стек (исчезновение копипаста).
- Нулевые изменения HTTP-контракта (маршруты, DTO, Swagger, коды ошибок).

**Non-Goals:**

- Никаких новых эндпоинтов и изменений схем БД (prisma-migrations-only не задействуется).
- Не трогаем доменные подсистемы: плагины, чат/SSE, telegram-мост, заказы — только их физическое перемещение.
- Не переделываем e2e-тесты и не меняем сценарии тестов; юнит-тесты переезжают вместе с файлами с минимальными правками путей.
- Не выносим UI в общую библиотеку компонентов вне репозитория.

## Decisions

### D1. Раскладка зон: типовые подпапки внутри crud/ и domain/

Бэкенд: `src/crud/{controllers,services,dto}/`, `src/domain/{controllers,services,dto,plugins}/`. Инфраструктура остаётся в корне `src/`: `guards/`, `prisma/`, `constants/`, `utils/`, `interfaces/`, `seed/` (и `app.module.ts`, `main.ts`, `api-version.ts`).

Распределение бэкенда:

- **crud/controllers:** admin-users, api-keys, button-presets, taxi-catalog, taxi-price-matrix, telegram-bots.
- **crud/services:** api-keys, button-presets, taxi-catalog, telegram-bots, users; `taxi-price-matrix` (чтение/запись пар цен, см. D5).
- **domain/controllers:** auth, chat, mock-bot, taxi-orders, telegram-launch, telegram-webhook, health, time; новые `admin-user-target` (см. D2) и `taxi-pricing` (см. D5).
- **domain/services:** auth, chat, chat-events, message-channel, mock-bot, taxi-car-assignment, taxi-orders, telegram-binding, telegram-bridge, telegram-webhook, dev-tunnel; новый `taxi-pricing.service` (см. D5).
- **domain/dto:** auth, chat, mock-bot, telegram-launch, telegram-target; **domain/plugins:** весь каталог `plugins/`.

Альтернатива «фича-папки» (`src/crud/taxi-catalog/` с колокацией controller+service+dto) отклонена: сохраняем привычный типовой расклад — меньше churn при `git mv`, проще ревью, единообразно с текущими колокационными спеками (спека едет вместе с исходником в ту же подпапку).

Правило зависимостей: **crud → domain запрещено, domain → crud разрешён** (домен может переиспользовать стек, стек не знает о домене). DTO, нужные обеим зонам, живут в `crud/dto/`: `error.dto.ts` (ApiErrorDto) и `keyboard.dto.ts` (его импортирует crud-овый `button-presets.dto` и инфраструктура `utils/`/`interfaces/`), поэтому в перечне domain/dto выше `keyboard` нет.

### D2. Разрешение существующей crud→domain зависимости

`taxi-catalog.service.ts` (crud) импортирует `TAXI_CAR_BUSY_STATUSES` из `taxi-car-assignment.service.ts` (domain) для проверки «машина занята» перед удалением. Константа статусов переезжает в инфраструктуру `src/constants/taxi.constants.ts`, а сам запрос «есть ли активный заказ у машин водителя» выполняется внутри crud-сервиса как его хук `assertDeletable` — фильтрация по статусам из констант это работа с хранилищем, не бизнес-логика. Альтернатива (инъекция доменного сервиса-назначателя в crud-сервис) отклонена: перевёрнутая зависимость сложнее и связывает зоны сильнее.

Реализация вскрыла ещё две crud→domain-связки, разрешённые так:

- `admin-users.controller` (crud) держал эндпоинт `PUT :id/telegram-target`, целиком делегирующий доменному `TelegramBindingService.setTarget` — это доменная операция (резолв владения ботом при назначении цели). Эндпоинт переезжает в новый `domain/controllers/admin-user-target.controller.ts` с тем же префиксом `admin/users`, guard-конвертом и прежним `operationId`; `telegram-target.dto` переезжает в `domain/dto`. Альтернатива (порт-интерфейс для crud-контроллера) отклонена: здесь кастомна сама операция, а не её реализация.
- `telegram-bots.controller` (crud) вызывал доменный `TelegramWebhookService` fire-and-forget после create/update/remove — сайд-эффект жизненного цикла, который не вынести из контроллера без событийной шины (новая зависимость — за пределами этого изменения). Контроллер теперь зависит только от порта `BotWebhookSyncPort` в инфраструктуре `src/interfaces/bot-webhook-port.interface.ts`; реализация — доменный `TelegramWebhookService`, привязанный в AppModule через `useExisting` (паттерн существующего `TelegramSender`). Альтернатива «перенести crud-контроллер ботов в домен» отклонена: его четыре маршрута — типовой entity-CRUD.

В обоих случаях HTTP-контракт не меняется; `operationId` переехавших операций фиксируется явно (`@ApiOperation({ operationId })` со старым значением), чтобы сгенерированный SDK и e2e-вызовы остались без правок (см. D6).

### D3. Бэкенд-стек: абстрактные базовые классы, не фабрики классов

`src/crud/crud.service.ts` — абстрактный `CrudService` с потоком «прочитать → провалидировать → записать → смаппить → перевести ошибку хранилища» и хуками: `validateCreate`, `validateUpdate`, `mapToDto`, `assertDeletable`, привязка к prisma-делегату через абстрактные свойства. Общие проверки (`requireNonEmptyString`, `requireNonNegativeInt`, `requireHhMm`, проверка уникальности → ConflictException, отсутствие → NotFoundException) входят в базу; наследник может целиком переопределить операцию как escape-hatch.

`src/crud/crud.controller.ts` — абстрактный контроллер с готовыми обработчиками list/create/update/remove, делегирующими сервису; наследник объявляет маршруты и **явные** Swagger-декорации. Копипасту guard-аннотаций сокращает фабрика декораторов `AdminCrudApi(tag, entity)` (`applyDecorators`: `@UseGuards(ApiKeyGuard, AdminGuard)` + `@ApiHeader` + `@ApiUnauthorizedResponse/@ApiForbiddenResponse` с ApiErrorDto).

Альтернатива «фабрика, генерирующая классы контроллеров» отклонена: Swagger-плагин и декораторы должны лежать на конкретных классах — сгенерированные классы теряют типизацию декораторов и читаемость; скилл controller-dto-swagger требует явных DTO-декораций. Альтернатива «только хелперы без базовых классов» отклонена: оставила бы повторение потока list/create/update/remove в каждом сервисе.

### D4. Фронтенд-стек: data-source + грид + форма

В `src/app/crud/`:

- `crud-data-source.ts` — абстрактный `CrudDataSource<TItem>`: сигналы `items/loading/error`, методы `load/create/update/remove`; после успешной записи — автоперезагрузка; ошибка → человекочитаемое сообщение (перенос `unwrap`/`describeSdkError`/`extractMessage` из taxi.service в общий `sdk-error.ts`).
- `crud-grid.component.ts` — таблица по конфигурации колонок `{key, label, format?, mono?}`, действия «Изменить»/«Удалить» с `window.confirm`, пустое состояние и ошибка списка; общие стили `pageStyles` переезжают в его `styles` (единый источник).
- `crud-form.component.ts` — форма по конфигурации полей `{name, label, type: text|number|checkbox|multiselect, required, options?, validate?(raw) }`: сигнальное состояние, `submitAttempted`/`submitting`/`formError` встроены, inline-ошибка под полем, предзаполнение при правке, блокировка кнопки на время запроса.

Страницы: cities, services, departure-slots, passenger-options переписываются в тонкие конфигурации (роут-компонент + массив колонок/полей + хендлеры). `drivers` сохраняет карточную раскладку с вложенными машинами: форма водителя и форма машины собираются из `CrudFormComponent`, таблицы машин — из `CrudGridComponent`. `telegram-bots-admin` переводится на стек как второй потребитель (таблица «Свои боты» + форма), секция привязки пользователя к боту остаётся кастомной — она доменная.

### D5. Разделение смешанных модулей

- Бэкенд: `taxi-price-matrix.controller` (crud) остаётся CRUD-контроллером (GET матрицы, PUT пары); `autoCalc` — доменная операция → метод уходит в новый `domain/services/taxi-pricing.service.ts`, а его маршрут — в новый `domain/controllers/taxi-pricing.controller.ts` с тем же префиксом `taxi/price-matrix`, guard-конвертом и прежним `operationId` (crud-контроллер, делегирующий доменному сервису, нарушил бы правило зависимостей из D1). Чистые хелперы `requirePrice`/`normalizePair` экспортируются из crud-сервиса для доменного переиспользования (domain → crud разрешён).
- Фронтенд: `taxi.service.ts` распадается на `crud/taxi/` (data-source справочников: cities, services, slots, passenger-options, drivers+cars) и `app/domain/taxi/` (`taxi-pricing.service`: matrix/setPairPrice/autoCalc; `taxi-orders.service`: loadOrders/updateOrderStatus с patch-in-place). Страницы orders и prices переезжают в `domain/taxi/`, cities/services/slots/passenger-options/drivers и layout-оболочка — в `crud/taxi/`; маршруты `/taxi/*` в `app.routes.ts` сохраняются и лишь перенаправляются на новые пути. Альтернатива «не резать taxi.service, оставить один файл» отклонена — она противоречит требованию разделения зон.

### D6. Порядок миграции и контроль контракта

Порядок: бэкенд (перемещение + правки импортов `.js`-суффиксов + app.module.ts + new stack) → проверка (tsc, vitest, unit) → фронтенд (stack + страницы + роуты) → проверка (tsc, jest) → сравнение swagger.json до/после (ожидается пустой diff) → e2e против живого бэкенда. `app.module.ts` правится одной целостной правкой (импорты + controllers + providers вместе — риск молча потерять регистрацию см. в docs/pitfalls). Контракт проверяется `git diff swagger.json` и прогоном e2e без правок их кода.

## Risks / Trade-offs

- [Swagger-метаданные на наследниках абстрактного контроллера потеряются или исказятся] → после перевода каждого контроллера сверять `swagger.json` diff (ожидается пустой); декорации операций остаются явными на конкретных классах.
- [Массовое перемещение ломает ~100 импортов с ESM `.js`-суффиксами] → перемещать зону целиком через `git mv` и править импорты одним проходом; компилятор `tsc --noEmit` ловит каждую несвернутую ссылку.
- [Абстрактный CrudService не покроет все сущности (drivers+cars, nested cars)] → escape-hatch: операция переопределяется целиком; стек обязателен для типовых справочников, исключения документируются в skill.
- [Фронтенд: перенос сигналов в общий компонент меняет поведение форм в деталях (фокус, скролл к форме при «Изменить»)] → юнит-тесты страниц переписываются на поведение (ошибки, подтверждения, перезагрузка), а не на внутренние сигналы; скролл-поведение карточек водителя сохраняется отдельным хендлером.
- [Рост абстракции: конфигурационные типы полей/колонок могут разрастись] → минимальный набор типов (text/number/checkbox/multiselect) уже покрывает все 6 существующих справочников; новые типы добавляются только при появлении реальной сущности (YAGNI).
- [Jest/Vitest кэши и Angular builder держат старые пути] → чистка `.angular/cache` и перезапуск тестов при странных «файл не найден».

## Migration Plan

Рефакторинг без миграций данных и без деплой-шагов: обычный коммит; откат — `git revert` серии. Живая БД и засиженный админ не затрагиваются; e2e продолжают работать от test-spawned ключей по канону e2e-fixture-hygiene.

## Open Questions

Нет — все развилки (типовые подпапки vs фича-папки; абстрактные классы vs фабрики; резать taxi.service или нет) разрешены выше с записью альтернатив.
