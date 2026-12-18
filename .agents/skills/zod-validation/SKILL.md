# Zod Validation — Schemas as the Single Entry Point

## Rule

Every input validation and value transformation in the backend goes through
a Zod schema in `backend/src/schemas/`:

- **One file — one schema.** The file name names the value
  (`preset-name.schema.ts`, `taxi-order.schema.ts`, `buttons.schema.ts`)
  and exports exactly one primary schema
  (`export const presetNameSchema = ...`).
- **The entry point is a public service method.** The service parses the
  DTO field on entry: `parseOrThrow(schema, value, codeOrResolver)`
  (from `errors/zod-parse.js`) converts a `ZodError` into a domain
  `ValidationError` carrying the given code and the first issue's
  message. No private `normalize*`/`require*` copies in services.
- **Message texts come from `errors/error-messages.ts`**, referenced
  inside the schema's issue (`message: ERROR_MESSAGES.X`) — the text is
  part of the HTTP contract, never re-typed inline.
- **Mapper schemas use `transform`.** A schema that builds a DTO from a
  ready row (`chat-message.schema.ts` → `ChatMessageDto`) is a transform
  function: `z.unknown().check(...).transform((row) => ({ ... }))`. The
  async step (e.g. resolving the bot name) stays in the service, which
  feeds the resolved value into the schema.

## Schema shapes

Single-message value (code is passed to `parseOrThrow` by the caller):

```ts
// schemas/api-key-name.schema.ts
export const apiKeyNameSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.API_KEY_NAME_REQUIRED,
      });
    }
  })
  .transform((value) => (value as string).trim());
```

Multi-message value (caller resolves the code from the message):

```ts
// schemas/bot-name.schema.ts
export const botNameSchema = z.unknown().check((ctx) => {
  /* issues per case */
});
export const botNameErrorCode = (error: ZodError): string => {
  /* match message → code */
};
```

Nullable passthrough (a `null` meaning "clear the column" must survive):
`bot-username.schema.ts` keeps `null → null`, trims strings, and maps
empty to `undefined` — check the DTO semantics before "normalizing" null.

## Why

- One validation definition per value: the service, the future pipe, and
  the mapper cannot drift apart.
- Zod gives composable checks + transforms; the old hand-rolled
  `normalizeName` + `require*` duplicates in services are gone.
- The message stays verbatim (e2e asserts it) while the code rides along
  in the error for programmatic handling.

## Forbidden patterns

| Anti-pattern                                                      | Why                                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `private normalizeName(...)`, `requireXxx()` in a service         | Duplicates the schema; validation drifts from the contract                |
| Inline error text in a schema (`message: 'Key name is required'`) | The verbatim text lives in `error-messages.ts`, asserted verbatim by e2e  |
| `z.string().min(1)` with Zod's default English messages           | Messages must come from the shared table                                  |
| Validating in the controller before the service                   | The public method is the entry point; the controller stays a thin adapter |
| Two exported schemas in one file                                  | One file — one schema; mappers included                                   |

## Self-check

```bash
# services keep no private normalize/parse validation helpers (schemas
# are the entry point; exported domain helpers like normalizePair or
# normalizeLanguage are value canonicalizers, not DTO validators)
grep -RnE "private (normalize|parse)[A-Z]" backend/src/crud/services backend/src/domain/services backend/src/domain/plugins
# schemas folder: one file per schema value
ls backend/src/schemas
```

Expected: no hits for the first; the second lists the schema files
(`email`, `password`, `timezone`, `language`, `api-key`, `buttons`,
`stored-buttons`, `message-content`, `reply-content`, `role`,
`callback-data`, `chat-event`, `chat-message`, `chat-stream-event`,
`hh-mm`, `positive-int`, `non-negative-int`, `non-empty-string`,
`boolean`, `preset-name`, `bot-name`, `bot-token`, `bot-username`,
`bot-settings`, `api-key-name`, `api-key-expires-at`, `taxi-order`,
`taxi-car-feature-ids`, `profile-user`).

## Related files

| File                                         | Role                                                       |
| -------------------------------------------- | ---------------------------------------------------------- |
| `backend/src/schemas/api-key-name.schema.ts` | Reference single-message schema                            |
| `backend/src/schemas/bot-name.schema.ts`     | Reference multi-message schema + message-equality resolver |
| `backend/src/schemas/chat-message.schema.ts` | Reference mapper schema (row → DTO via transform)          |
| `backend/src/errors/zod-parse.ts`            | `parseOrThrow(schema, value, codeOrResolver)`              |
| `backend/src/errors/error-messages.ts`       | Verbatim texts referenced by schemas                       |
| `backend/src/crud/crud.service.ts`           | Shared `require*` helpers built on the generic schemas     |
| `.agents/skills/domain-errors/SKILL.md`      | Companion rule: the error the parse throws                 |
