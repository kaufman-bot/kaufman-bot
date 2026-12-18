# CRUD / Domain Layering — Zones & Generic CRUD Stack

## Rule

Backend code lives in one of two zones, and the dependency direction is fixed:

- `backend/src/crud/` — storage-shaped entities and their generic stack
  (controllers, services, DTOs). **crud → domain imports are forbidden.**
- `backend/src/domain/` — business logic, use cases, plugins (controllers,
  services, DTOs, plugins). **domain → crud is allowed** (the domain may
  reuse the stack; the stack never learns about the domain).

Two consequences:

1. Shared constants needed by both zones (e.g. `TAXI_CAR_BUSY_STATUSES`)
   live in infrastructure `backend/src/constants/`, never inside a domain
   service that crud would have to import.
2. Every typical entity CRUD must sit on the generic stack
   (`CrudService` + `CrudController` + `AdminCrudApi`) instead of re-rolling
   the flow, validation helpers, and guard envelope per entity.

## Backend zone layout

| Path                                                                                         | Contains                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/crud/controllers/`                                                                      | Entity CRUD controllers (admin-users, api-keys, button-presets, taxi-catalog, taxi-price-matrix, telegram-bots)                                                                                                                                     |
| `src/crud/services/`                                                                         | Entity CRUD services + the stack consumers                                                                                                                                                                                                          |
| `src/crud/dto/`                                                                              | CRUD DTOs; DTOs shared by both zones (`error.dto`, `keyboard.dto`) also live here                                                                                                                                                                   |
| `src/crud/crud.service.ts`                                                                   | Abstract `CrudService` + shared helpers + `CrudDelegate`                                                                                                                                                                                            |
| `src/crud/crud.controller.ts`                                                                | Abstract `CrudController` (undecorated handler bodies)                                                                                                                                                                                              |
| `src/crud/admin-crud-api.ts`                                                                 | `AdminCrudApi` decorator factory (guards + ApiHeader + 401/403)                                                                                                                                                                                     |
| `src/domain/controllers/`                                                                    | Use-case endpoints (auth, chat, mock-bot, taxi-orders, taxi-pricing, telegram-launch/webhook, health, time, admin-user-target)                                                                                                                      |
| `src/domain/services/`                                                                       | Business services (chat, taxi orders/pricing, telegram bridge/binding/webhook)                                                                                                                                                                      |
| `src/domain/interfaces/`                                                                     | Shared domain-only types, one file per type (chat-event, message-source, message-reply-snapshot)                                                                                                                                                    |
| `src/domain/dto/`                                                                            | Domain-only DTOs                                                                                                                                                                                                                                    |
| `src/domain/plugins/`                                                                        | Bot plugins — one folder per plugin (`ping-pong/`, `time/`, `settings/`, `taxi/`); the dispatcher `bot-plugins.service.ts` and `bot-plugin.interface.ts` stay in the root; a plugin-only service (`taxi-car-assignment`) lives in the plugin folder |
| `src/schemas/`                                                                               | Zod schemas (validation + DTO mappers), one schema per file — parsed at the entry point of a public service method                                                                                                                                  |
| `src/constants/`, `src/guards/`, `src/prisma/`, `src/utils/`, `src/interfaces/`, `src/seed/` | Infrastructure (importable from both zones)                                                                                                                                                                                                         |

## When the stack applies

**Applies** when an entity is: addressed by a single row `id`, stored through
one prisma delegate, served by the standard `list/create/update/remove`
flow, and its list answers wrap the array in a DTO (`{ cities: [...] }`).

**Documented exceptions (do not force-fit):**

| Case                                                                                    | How to implement instead                                                                                                                                                                             |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Composite row key (`taxi cars` under a driver: `(driverId, carId)`)                     | A plain service that reuses the standalone helpers from `crud.service.ts` (`requireExisting`, `ensureUnique`, `require*`), no base class                                                             |
| No row id at all (`taxi price matrix`, pair-addressed cities)                           | Plain service with its own flow; the controller still uses `@AdminCrudApi()` for the guard envelope                                                                                                  |
| Operation is business logic (autoCalc price, webhook sync)                              | Belongs in `src/domain/`, not in the crud stack                                                                                                                                                      |
| A single operation needs custom flow                                                    | Escape hatch: override that one method (e.g. `TaxiCitiesService.remove` runs the draft-orders reset in a transaction)                                                                                |
| Owner-scoped rows (`(ownerId, id)` addressing: button presets, telegram bots, api keys) | `@AdminCrudApi()` envelope + shared helpers; the ownership filter and conditional `updateMany`/`deleteMany` stay in the service — masked 404 (presets, bots) or explicit 403 (api keys) per contract |

## How to declare an entity on the stack

1. **DTOs** in `src/crud/dto/<entity>.dto.ts` — every field decorated with
   `@ApiProperty` (see `controller-dto-swagger`); list DTO wraps the array
   under a key.
2. **Service** extends `CrudService<Row, ListDto, CreateDto, UpdateDto>`:
   - set `delegate` (prisma delegate cast via `as unknown as CrudDelegate<Row>`),
     `label` (used in the `404 "<Label> not found"` message), `listOrder`,
     optional `rowInclude` (added to every read/write for cascade answers);
   - implement `validateCreate`/`validateUpdate` (return the normalized
     `data` payload) and `mapToDto` (wraps rows into the list DTO);
   - veto deletion in `assertDeletable` (throw with the exact message —
     e.g. busy cars/drivers);
   - reuse the exported helpers `requireNonEmptyString`,
     `requireNonNegativeInt`, `requirePositiveInt`, `requireHhMm`,
     `requireBoolean`, `requireExisting`, `ensureUnique` — never re-roll
     private copies.
3. **Controller** — one concrete class:
   - explicit routes and **explicit Swagger decorations on every method**;
     the abstract base stays undecorated (Nest scans the prototype chain —
     decorated base methods would double-register routes);
   - delegate handler bodies to the service (or extend `CrudController`
     for the ready-made bodies);
   - apply `@AdminCrudApi()` on the class for the guard envelope
     (`ApiKeyGuard` + `AdminGuard` + `X-API-Key` header + 401/403
     `ApiErrorDto` responses). Deviating 401 wording is passed via
     `AdminCrudApi({ unauthorizedDescription: '...' })`.
4. **Register** the service in `AppModule.providers` (single-module rule,
   see `backend-module-topology`).

## Entities already on the stack

| Entity                                                                    | How it uses the stack                                                                                                                                                                                                         |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Taxi cities, extra services, dynamic steps, dynamic step options, drivers | `CrudService` descendants (full row flow)                                                                                                                                                                                     |
| Taxi cars                                                                 | Composite key `(driverId, carId)` — standalone helpers, no base class                                                                                                                                                         |
| Taxi price matrix                                                         | Pair-addressed — own flow, `@AdminCrudApi()` envelope only                                                                                                                                                                    |
| Admin users (`UsersService`)                                              | `@AdminCrudApi()` envelope + shared `requireBoolean`; the row flow is not inherited (no create operation, actor-guarded remove)                                                                                               |
| Button presets, telegram bots                                             | Owner-scoped `(ownerId, id)` rows — `@AdminCrudApi()` envelope with each controller's pinned wording + shared `requireBoolean`; ownership filter and conditional writes stay in the service                                   |
| API keys                                                                  | Owner-scoped with a **non-admin** envelope — the controller stays explicitly decorated and must NOT get `AdminCrudApi` (only `ApiKeyGuard`, own header wording, no class-level 403; foreign keys answer 403 on update/remove) |

Legacy entity-specific validators with their own message wording (e.g.
`Preset name cannot be empty`) are kept verbatim — the strings are part
of the HTTP contract; new entities must use the stack helpers instead.

## Contract preservation (do not break)

- `operationId` is generated as `${ControllerClassName}_${methodName}_v${version}`
  (no custom generator in `main.ts`). Renaming a controller class or method
  **changes the OpenAPI contract** and the generated frontend SDK. Keep names.
- Error messages are asserted verbatim by e2e (`City not found`,
  `License plate already exists: "X"`, `Car is busy with an active taxi order
and cannot be deleted`, ...). Preserve the exact strings.
- After translating an entity onto the stack, verify the contract:
  build, boot once, and diff the regenerated `swagger.json` against the
  pre-refactor version — the semantic diff must be empty.

## Self-check

```bash
# crud must never import domain
grep -RnE "from '.*domain/" backend/src/crud/
# stack consumers extend the base (services on the flow)
grep -Rln "extends CrudService" backend/src/crud/services/
```

Expected: no hits for the first; the second lists the stack descendants
(`taxi-cities`, `taxi-extra-services`, `taxi-dynamic-steps`,
`taxi-dynamic-options`, `taxi-drivers`). Composite-key and pair-addressed
services (cars, price matrix) legitimately do not appear.

## Related files

| File                                                | Role                                                  |
| --------------------------------------------------- | ----------------------------------------------------- |
| `backend/src/crud/crud.service.ts`                  | Abstract flow + shared helpers + `CrudDelegate`       |
| `backend/src/crud/crud.controller.ts`               | Undecorated handler bodies (`CrudFlow`)               |
| `backend/src/crud/admin-crud-api.ts`                | Guard envelope factory                                |
| `backend/src/crud/services/taxi-catalog.helpers.ts` | Shared driver include + busy-cars check (D11/D2)      |
| `backend/src/constants/taxi.constants.ts`           | Shared statuses kept out of domain (D2)               |
| `.agents/skills/controller-dto-swagger/SKILL.md`    | Companion rule: explicit DTO/Swagger decorations      |
| `.agents/skills/backend-module-topology/SKILL.md`   | Companion rule: one AppModule, providers registration |
| `.agents/skills/zod-validation/SKILL.md`            | Companion rule: schema entry points in services       |
| `.agents/skills/domain-errors/SKILL.md`             | Companion rule: domain errors replace HTTP exceptions |
| `.agents/skills/shared-code-placement/SKILL.md`     | Companion rule: constants, interfaces, plugin folders |

## Frontend zone layout

The same two zones exist under `frontend/src/app/`, with the identical
fixed dependency direction (**crud → domain imports are forbidden**;
domain → crud is allowed):

| Path                                | Contains                                                                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/crud/`                     | Admin CRUD screens + the generic frontend stack: `crud-data-source.ts`, `crud-grid.component.ts`, `crud-form.component.ts`, plus `sdk-client.ts` / `sdk-error.ts` |
| `src/app/crud/taxi/`                | Taxi admin screens (cities, services, departure-slots, passenger-options, drivers, `taxi-admin-layout`) + `taxi-catalog.service.ts` sources                       |
| `src/app/crud/telegram-bots-admin/` | Bots admin screen; `telegram-bots-admin.service.ts` holds the HttpClient-backed `TelegramBotsSource` and the bespoke users service                                |
| `src/app/domain/`                   | Business-logic screens (chat, dashboard, mock-bot, login, taxi orders/prices)                                                                                     |
| `src/app/` root                     | Infrastructure: navbar, auth.guard, auth.interceptor, session.service, utils — importable from both zones                                                         |

## When the frontend stack applies

**Applies** when a screen is a rows table + a create/edit form over one
resource: the grid renders by column configuration, the form by field
configuration, and the source owns list loading and auto-reload.

**Documented exceptions (do not force-fit):**

| Case                                                              | How to implement instead                                                                                                                                                          |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nested rows under a parent card (taxi cars under a driver)        | `CrudGrid` with `canEdit=false` inside the card; the car form opens per card; the shared driver form sits at the bottom and is scrolled to via a `#anchor` ref + `scrollIntoView` |
| A section that is not row CRUD (bots: user-to-bot assignment row) | Stays bespoke (own service method + template); the rest of the screen still uses the stack                                                                                        |
| Two forms on one page (drivers)                                   | Two `CrudForm` instances addressed by string template refs (`viewChild('driverForm')`)                                                                                            |

## How to declare a page on the stack

1. **Source** extends `CrudDataSource<Row>` (`crud-data-source.ts`):
   - the base provides the `items/loading/error` signal triplet, `load()`
     (a failure keeps the previously loaded rows and only sets `error` via
     `mapError`), and `protected write(operation)` (re-throw + auto-reload
     after a successful write);
   - implement `fetchItems()` — SDK-backed pages call `unwrap(sdk.…)` and
     get Russian messages from `TaxiApiError`; HttpClient-backed pages use
     `firstValueFrom(http.…)` and override `mapError` (plus wrap `write`)
     with `describeApiError` (see `telegram-bots-admin.service.ts`);
   - add typed `create*/update*/remove*` methods that return
     `this.write(() => …)` — never call the mutation and `load()` by hand.
2. **Grid** `crud-grid.component.ts`: `columns` as `CrudGridColumn<Row>[]`
   (`header`, `value`, `mono`, a boolean `toggle` column with `checked`, or
   a `cell` TemplateRef with the row as `$implicit`); `confirmMessage` per
   row, `emptyMessage`, `canEdit=false` for remove-only lists; bind
   `(edit)` / `(remove)` / `(toggle)`; per-action failures go into
   `[actionError]`.
3. **Form** `crud-form.component.ts`: `fields` as `CrudFormField[]`
   (`text`/`number`/`checkbox`/`multiselect`, `multiline`, `maxLength`,
   `pattern`, `min`, `validate`, `hint`, `placeholder`, `initial`); a field
   is required iff it has `requiredMessage`; `optionalOnEdit` makes it
   required on create only; inline validation shows after a touch or a
   submit attempt. Inputs `editing`/`submitting`/`error` and labels
   `createLabel`/`editLabel`/`savingLabel`/`cancelLabel`; outputs
   **`save`** (mapped: trimmed text, coerced numbers, copied arrays) and
   `cancel`; public `prefill(row)` / `resetForm()`.
4. **Page wiring**: `editingId`/`submitting`/`formError` signals;
   `(edit)` → `form().prefill(row)`; on a successful save → `resetForm()`;
   on a failure → the message lands in the form's `[error]` input (the
   list stays untouched — that is the source's contract).
5. **Dark theming**: override the `--grid-*` / `--form-*` custom properties
   on the component host (`.bots-grid` / `.bots-form` classes) instead of
   copying the styles or re-rolling page-level `pageStyles` blobs.

## Frontend stack pitfalls

- **The form output is `save`, never `submit`.** Angular registers a native
  DOM listener next to every output binding, so the native `submit` event
  bubbling from the inner `<form>` hits the same page handler a second
  time with the raw event (double write calls — one real payload, one
  `SubmitEvent`). Never name an output after a native event that can
  bubble from inside the component.
- All form field values live in signals inside `CrudFormComponent`; a
  computed over plain fields would freeze after the first read.
- `@if (expr; as x)` is legal only on the primary `@if` block, not on
  `@else if` (JIT error; caught by the unit tests).
- The stack does not use `FormsModule`/`ngModel`: plain
  `(submit)="onSubmit($event)"` with `preventDefault()`, property bindings
  plus `(input)`/`(change)`; number fields render `type="text"` with
  `inputmode="numeric"` and are coerced on submit.
- Page tests whose source loads through promises must flush microtasks
  after `HttpTestingController.flush()` (`await new Promise(setTimeout 0)`
  - `detectChanges`); a synchronous second `detectChanges` sees the
    pre-load state.
- `CrudFormField.validate` receives `string | number` (text vs number
  fields) — coerce with `String(value)` inside text-field validators.

## Self-check (frontend)

```bash
# crud must never import domain
grep -RnE "from '.*domain/" frontend/src/app/crud/
# stack consumers (sources)
grep -Rln "extends CrudDataSource" frontend/src/app/crud/
```

Expected: no hits for the first; the second lists the five
`taxi-catalog.service.ts` sources plus `TelegramBotsSource` (and the
stack's own spec fixture).

## Related files (frontend)

| File                                                   | Role                                             |
| ------------------------------------------------------ | ------------------------------------------------ |
| `frontend/src/app/crud/crud-data-source.ts`            | Signal triplet + auto-reload `write`             |
| `frontend/src/app/crud/crud-grid.component.ts`         | Configured columns, row actions, confirm         |
| `frontend/src/app/crud/crud-form.component.ts`         | Configured fields, inline validation, prefill    |
| `frontend/src/app/crud/taxi/taxi-catalog.service.ts`   | Five SDK-backed sources                          |
| `frontend/src/app/crud/telegram-bots-admin.service.ts` | HttpClient-backed source + bespoke users service |
