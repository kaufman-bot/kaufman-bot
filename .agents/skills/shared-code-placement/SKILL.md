# Shared Code Placement — Constants, Interfaces, Plugin Folders

## Rule

Shared code lives in dedicated homes, one level above its consumers:

- **Constants** → `backend/src/constants/<домен>.constants.ts`
  (`auth.constants.ts`, `taxi.constants.ts`, `api-key.constants.ts`,
  `telegram-bot.constants.ts`). A value moves there when a second file
  needs it or it belongs to the domain vocabulary (`TAXI_CAR_BUSY_STATUSES`,
  `MAX_BOT_NAME_LENGTH`). Named exported consts, no default exports.
- **Shared types/interfaces** → interfaces folders by zone, one file per
  type:
  - `backend/src/interfaces/` — cross-zone infrastructure types
    (`bot-webhook-port.interface.ts`);
  - `backend/src/domain/interfaces/` — domain-only types
    (`chat-event.interface.ts`, `message-source.interface.ts`,
    `message-reply-snapshot.interface.ts`);
  - `backend/src/crud/interfaces/` — crud-zone types
    (`taxi-driver-with-cars.interface.ts`).
    Types consumed by exactly one file may stay next to that file
    (e.g. `KeyLookupResult` inside `api-keys.service.ts`); a type imported
    from another file never stays exported from a service.
- **Bot plugins** → `backend/src/domain/plugins/<имя>/` — one folder per
  plugin with its spec (`ping-pong/`, `time/`, `settings/`, `taxi/`).
  The dispatcher `bot-plugins.service.ts` (+ spec) and the
  `bot-plugin.interface.ts` token stay in the `plugins/` root. **A
  service used only by one plugin lives in that plugin's folder**
  (`taxi-car-assignment.service.ts` → `plugins/taxi/`); the domain
  `services/` folder is for use cases shared across features. The
  plugin's main-menu/navigation contract (`menu`, `editLast`,
  `navigation`, `menu:*` ownership) is defined in `bot-plugin-menu`.

## Why

- A shared constant re-declared in two files drifts (limits change on
  one side); the constants folder makes the vocabulary greppable.
- Interfaces exported from service files make import graphs cycle-prone
  and hide contracts; a per-type interface file is importable from both
  zones without dragging a service in.
- Plugin folders keep a plugin's world (handler + spec + its private
  service) reviewable in one place; mixing plugin-only services into
  `domain/services/` blurs the zone the stack rules rely on
  (`crud-domain-structure`).

## Forbidden patterns

| Anti-pattern                                                      | Why                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| Inline `const MAX_NAME_LENGTH = 128` inside a service when shared | Limit drift; move to `constants/<домен>.constants.ts`              |
| `export interface ChatXxx` from `chat.service.ts`                 | Shared chat types live in `domain/interfaces/` (one file per type) |
| A plugin-only service under `domain/services/`                    | Only one consumer (the plugin); it belongs in `plugins/<имя>/`     |
| New plugin files dropped in the `plugins/` root                   | The root holds only the dispatcher and the shared interface/token  |
| A shared interface under `src/interfaces/` for domain-only types  | Zone separation: domain types stay in `domain/interfaces/`         |

## Self-check

```bash
# shared chat/bot types are not exported from service files
grep -RnE "^export (interface|type) (Chat|Message|BotPlugin)[A-Za-z]*" backend/src/crud/services backend/src/domain/services backend/src/domain/controllers
# plugins live in folders; the root keeps only dispatcher + interface
ls backend/src/domain/plugins
```

Expected: no hits for the first; the second lists
`bot-plugin.interface.ts`, `bot-plugins.service.ts` (+ spec) and the
plugin folders `ping-pong/`, `settings/`, `taxi/`, `time/`.

## Related files

| File                                                             | Role                                                    |
| ---------------------------------------------------------------- | ------------------------------------------------------- |
| `backend/src/constants/`                                         | Shared constant vocabulary (auth, chat, taxi, api-key…) |
| `backend/src/domain/interfaces/`                                 | Domain-only shared types (chat event, message source)   |
| `backend/src/interfaces/bot-webhook-port.interface.ts`           | Cross-zone port interface                               |
| `backend/src/domain/plugins/taxi/taxi-car-assignment.service.ts` | Reference plugin-only service placement                 |
| `backend/src/domain/plugins/bot-plugin.interface.ts`             | Plugin contract + `BOT_PLUGINS` token (folder root)     |
| `.agents/skills/crud-domain-structure/SKILL.md`                  | Companion rule: zone table incl. plugin folders         |
| `.agents/skills/bot-plugin-menu/SKILL.md`                        | Companion rule: plugin main-menu/navigation contract    |
