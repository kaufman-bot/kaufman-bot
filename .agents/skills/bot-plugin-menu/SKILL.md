# Bot Plugin Menu — Main Menu and Navigation Contract

## Rule

Every user-facing bot plugin lives in `backend/src/domain/plugins/<name>/`
and participates in the main menu through the `BotPlugin` contract
(`backend/src/domain/plugins/bot-plugin.interface.ts`):

- declare a `menu` item with localized `title` on **both** `en` and `ru`
  plus `open({ user })` returning the plugin's start screen;
- mark navigation screens (screens with a keyboard that are part of a
  in-place flow, or entry/confirmation screens) with `navigation: true`
  and, when the screen rewrites the previous bot message, `editLast: true`;
- keep terminal replies (receipts, cancellations, errors, one-shot
  text answers) as **plain strings** without `editLast`/`navigation`;
- register the plugin in `AppModule` and in the `BOT_PLUGINS` factory
  `inject` list — its position there is both dispatch priority and the
  main-menu button order.

The dispatcher (`BotPluginsService`) owns the main menu
(`main-menu/main-menu.ts`): `/start` builds the menu from plugins that
declared `menu`, `menu:open:<name>` calls `menu.open({ user })` forcing
`editLast: true`, and every navigation reply gets the localized
«Перейти в главное меню»/`Back to main menu` button (`menu:home`)
appended automatically as the last button before `buttonsSchema`
validation. Plugins never build or handle `menu:*` payloads themselves.

## Required integration

1. **Folder and registration** — `backend/src/domain/plugins/<name>/`
   with the plugin class and its `.spec.ts` next to it; a service used
   only by this plugin lives in the same folder. Add the class to
   `AppModule.providers` and to the `inject` list of `BOT_PLUGINS`
   (order = priority and menu button order).
2. **`menu` declaration** — `readonly menu: BotPluginMenuEntry = { title:
   { en: '…', ru: '…' }, open: ({ user }) => … }`. `open` must return
   the plugin's start screen without side effects beyond the normal
   start command (e.g. taxi may create/resume a draft, settings only
   reads). `open` may return a string or an object reply; the dispatcher
   wraps it with `editLast: true`.
3. **Start command** — text commands are matched exact, trimmed and
   case-insensitive (`/ping` + legacy `ping`, `/time` + legacy `time`,
   `/settings`, `/taxi`). Reserve `/start` and the `menu:*` namespace
   for the main-menu core.
4. **Navigation flags** — object replies that are navigation screens set
   `navigation: true`; replies that rewrite the previous bot message in
   place also set `editLast: true`, and continue to set it for button
   presses of the flow (so the dispatcher appends the back button and
   the chat/Telegram clients edit the same bubble). The start command
   itself (`/settings`, `/taxi`, …) stays a new message: `navigation:
   true` without `editLast` (or a plain string for one-shot plugins).
5. **Terminal replies** — receipts, cancellations, refusals and
   one-shot answers (`/ping` pong, `/time` timestamp) stay plain strings
   — no `navigation`, no `editLast`, no back button.
6. **Button limits** — the whole reply keyboard, **including** the
   automatic back button, must fit `buttonsSchema` (`MAX_BUTTONS = 12`
   in `backend/src/constants/buttons.constants.ts`): a paginated screen budget is
   `N items + page nav + action buttons + 1 menu button ≤ 12`. Keep
   `callbackData` within Telegram's 64-byte limit and use a stable
   plugin-owned namespace (`<plugin>:<action>[:<id>[:<page>]]`).
7. **Localization** — user-facing strings live in a
   `Record<Language, …>` table (`en`/`ru`) inside the plugin (or a
   shared table when reused) and are selected with
   `normalizeLanguage(user.language) ?? 'en'`. `menu.title` must cover
   both languages.
8. **Callbacks opt-in** — set `handlesCallbacks = true` only if the
   plugin actually handles button payloads; text-only plugins leave it
   unset. `menu:*` payloads are platform navigation and require no
   opt-in.
9. **Tests and docs** — unit spec next to the plugin: menu declaration
   and localized titles, `open` (with and without existing state),
   start command and non-matches, navigation flags on screens,
   absence of flags on terminal replies, pagination/button-cap limits,
   and all payload branches. Cover the menu path in the e2e suite and
   update `backend/README.md` / `docs/architecture.md` descriptions.

## Forbidden

| Anti-pattern                                                             | Why                                                                                 |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Hard-coded «Back to main menu» / `menu:home` button in a plugin          | The dispatcher appends it automatically for navigation replies; duplicates/order drift |
| Plugin declares or handles `menu:*` payloads (`/start`, `menu:home`, `menu:open:*`) | Reserved for `main-menu` core; `/start` is intercepted before plugin matching        |
| `menu` item with only one language or an `open` that throws for a new user | Menu is localized for `en`/`ru`; `open` must render a start screen in any state      |
| Terminal reply built as an object with `editLast`/`navigation` or a back button | Terminal replies stay plain strings/new messages without the menu button            |
| Navigation screen missing `navigation: true` (or relying on a manual menu button) | Dispatcher only appends the back button to navigation replies                        |
| Navigation reply exceeding 12 buttons after the automatic back button    | `buttonsSchema` rejects the whole reply; the user gets silence                      |
| Callback payload longer than 64 bytes or outside the plugin namespace    | Telegram rejects callback data; payloads must stay Telegram-safe and owned            |
| Plugin logic added to `ChatService` or `BotPluginsService`               | Dispatch/menu core stays generic; plugins plug in through `BotPlugin` only          |

## Self-check

```bash
# every visible plugin declares a menu item (expect 4 hits: ping-pong, time, settings, taxi)
grep -Rn "menu: BotPluginMenuEntry" backend/src/domain/plugins --include='*.plugin.ts'
# no plugin builds the main-menu back button itself (expect no hits)
grep -Rn "menu:home" backend/src/domain/plugins --include='*.plugin.ts'
# plugins are registered in BOT_PLUGINS in AppModule order
grep -Rn "BOT_PLUGINS" backend/src/app.module.ts
```

Expected: the first grep lists all four built-in plugins; the second
prints nothing; the `BOT_PLUGINS` factory `inject` list includes the
new plugin after its provider registration. Then run the plugin unit
specs and the plugin/menu e2e suite.

## Related files

| File                                                       | Role                                                         |
| ---------------------------------------------------------- | ------------------------------------------------------------ |
| `backend/src/domain/plugins/bot-plugin.interface.ts`       | `BotPlugin`, `BotPluginReply`, `BotPluginMenuEntry` contract |
| `backend/src/domain/plugins/main-menu/main-menu.ts`        | Menu texts, `/start` key, `menu:home`, `menu:open:<name>`    |
| `backend/src/domain/plugins/bot-plugins.service.ts`        | Dispatcher: menu interception, back button, validation       |
| `backend/src/domain/plugins/settings/settings.plugin.ts`   | Reference plugin with `editLast` + `navigation` screens      |
| `backend/src/domain/plugins/taxi/taxi.plugin.ts`           | Reference wizard plugin with pagination within 12 buttons    |
| `backend/src/constants/buttons.constants.ts`               | `MAX_BUTTONS = 12` keyboard button cap                        |
| `backend/src/schemas/buttons.schema.ts`                    | `buttonsSchema` (1..12 buttons, title/callback limits)       |
| `docs/architecture.md`                                     | Plugin contract, main menu and «Добавление нового плагина»   |
| `backend/README.md`                                        | Built-in plugins, main menu and "To add a new plugin"        |
| `.agents/skills/shared-code-placement/SKILL.md`            | Plugin folder and shared constants/types placement           |
