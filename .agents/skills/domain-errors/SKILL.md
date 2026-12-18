# Domain Errors — AppError, Codes/Texts, and the Global Filter

## Rule

Services, utilities, and plugins throw **domain errors only**: subclasses
of `AppError` from `backend/src/errors/app-error.ts` —
`ValidationError` (400), `UnauthorizedError` (401), `ForbiddenError`
(403), `NotFoundError` (404), `ConflictError` (409). Each carries a
machine-readable `code` and the verbatim `message`:

```ts
throw new NotFoundError(ERROR_CODES.TAXI_ORDER_NOT_FOUND, ERROR_MESSAGES.TAXI_ORDER_NOT_FOUND);
```

- Codes live in `errors/error-codes.ts` in the `<ДОМЕН>_<ПРИЧИНА>`
  format; texts live in `errors/error-messages.ts`. Both are a single
  source — a new error starts as a row in each table, never as an inline
  string. Parameterized texts are functions
  (`ERROR_MESSAGES.BUTTON_CALLBACK_EMPTY(index)`).
- HTTP mapping is centralized in `HttpExceptionFilter`
  (`errors/http-exception.filter.ts`), registered globally via
  `{ provide: APP_FILTER, useClass: HttpExceptionFilter }` in
  `AppModule`. It maps the error kind to the status above with the
  verbatim message; `HttpException` from Nest passes through as is;
  anything else is a 500 with a server-side log and no detail leak.
- **Guards are the documented exception**: `ApiKeyGuard`/`AdminGuard`
  keep throwing Nest `UnauthorizedException`/`ForbiddenException` — the
  filter passes them through unchanged, preserving their Swagger-documented
  shape.

## Why

- The service layer stays transport-free: the same validation answers a
  REST request, a bot reply, and a unit test with one exception type.
- Codes give programmatic consumers (frontend SDK, tests) a stable key;
  messages give humans the contract text that e2e asserts verbatim.
- One filter means one place that decides statuses — no scattered
  status choices.

## Forbidden patterns

| Anti-pattern                                                            | Why                                                                             |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `BadRequestException`/`NotFoundException`/… in services, utils, plugins | Transport exception in the business layer; the filter would map it by guesswork |
| Inline message strings (`throw new NotFoundError('Order not found')`)   | The text must ride from `ERROR_MESSAGES` to stay verbatim and refactorable      |
| Adding a code without a message row (or vice versa)                     | The tables are the contract inventory; a gap breaks the mapping                 |
| Mapping error kinds to statuses inside a service                        | Status choice belongs to the global filter only                                 |
| `console.error` + silent swallow where a domain error belongs           | Hides failures from the contract; the filter logs 500s itself                   |

## Self-check

```bash
# no transport exceptions outside controllers/guards
grep -RnE "throw new \w*Exception" backend/src/crud/services backend/src/domain/services backend/src/domain/plugins backend/src/utils backend/src/errors
# errors always carry a code from the shared table
grep -RnE "throw new (ValidationError|NotFoundError|ConflictError|ForbiddenError|UnauthorizedError)\('[^']+'" backend/src/crud/services backend/src/domain/services backend/src/domain/plugins
```

Expected: no hits for both (controllers under `crud/controllers/` and
`domain/controllers/` and the guards keep HTTP exceptions by design).

## Related files

| File                                          | Role                                                      |
| --------------------------------------------- | --------------------------------------------------------- |
| `backend/src/errors/app-error.ts`             | `AppError` + kind subclasses with `code`/`message`        |
| `backend/src/errors/error-codes.ts`           | Code inventory (`<ДОМЕН>_<ПРИЧИНА>`)                      |
| `backend/src/errors/error-messages.ts`        | Verbatim texts, parameterized where needed                |
| `backend/src/errors/http-exception.filter.ts` | Global mapping kind → status, `HttpException` passthrough |
| `backend/src/errors/zod-parse.ts`             | `ZodError` → `ValidationError` (schema entry point)       |
| `backend/src/app.module.ts`                   | `{ provide: APP_FILTER, useClass: HttpExceptionFilter }`  |
| `.agents/skills/zod-validation/SKILL.md`      | Companion rule: how validation produces these errors      |
