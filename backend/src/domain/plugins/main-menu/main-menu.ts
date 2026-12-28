import type { KeyboardButtonDto } from '../../../crud/dto/keyboard.dto.js';
import type { User } from '../../../generated/prisma/client.js';
import type { Language } from '../../../generated/prisma/enums.js';
import { normalizeLanguage } from '../../../utils/language.js';
import type {
  BotPlugin,
  BotPluginReply,
  BotPluginSourceKind,
} from '../bot-plugin.interface.js';

/** Exact text command that opens the main menu as a new bot message. */
export const MAIN_MENU_START_COMMAND = '/start';

/** Callback payload of the «Back to main menu» button. */
export const MAIN_MENU_HOME_CALLBACK = 'menu:home';

/** Prefix of the plugin-button payloads in the main menu. */
export const MAIN_MENU_OPEN_PREFIX = 'menu:open:';

/** User-facing strings of the main menu, keyed by the active language. */
const MAIN_MENU_TEXTS: Record<Language, { description: string; back: string }> =
  {
    en: {
      description:
        'KaufmanBot is your assistant bot for chat, time checks, settings ' +
        'and taxi ordering. Choose a section below:',
      back: 'Back to main menu',
    },
    ru: {
      description:
        'KaufmanBot — ваш бот-помощник для чата, проверки времени, ' +
        'настроек и заказа такси. Выберите раздел ниже:',
      back: 'Перейти в главное меню',
    },
  };

/** Main-menu navigation action carried by a user message/button payload. */
export type MainMenuAction =
  | { type: 'start' }
  | { type: 'home' }
  | { type: 'open'; name: string };

/** Active language of the user with a safe English fallback. */
function menuLanguage(user: User): Language {
  return normalizeLanguage(user.language) ?? 'en';
}

/**
 * Recognizes a main-menu command/payload (design D1): the exact `/start`
 * text command, the `menu:home` button and `menu:open:<name>` buttons. These
 * payloads are handled by the dispatcher core before plugin matching.
 */
export function resolveMainMenuAction(
  content: string,
  kind: BotPluginSourceKind,
): MainMenuAction | null {
  const value = content.trim();
  if (kind === 'TEXT') {
    return value.toLowerCase() === MAIN_MENU_START_COMMAND
      ? { type: 'start' }
      : null;
  }
  if (value === MAIN_MENU_HOME_CALLBACK) {
    return { type: 'home' };
  }
  if (value.startsWith(MAIN_MENU_OPEN_PREFIX)) {
    return {
      type: 'open',
      name: value.slice(MAIN_MENU_OPEN_PREFIX.length),
    };
  }
  return null;
}

/**
 * Builds the main-menu screen: the localized bot description plus one button
 * per plugin that declared a `menu` item, in registration order.
 */
export function buildMainMenuReply(
  plugins: readonly BotPlugin[],
  user: User,
): { text: string; buttons: KeyboardButtonDto[] } {
  const language = menuLanguage(user);
  return {
    text: MAIN_MENU_TEXTS[language].description,
    buttons: plugins
      .filter((plugin) => plugin.menu !== undefined)
      .map((plugin) => ({
        title: plugin.menu!.title[language],
        callbackData: `${MAIN_MENU_OPEN_PREFIX}${plugin.name}`,
      })),
  };
}

/** Localized «Back to main menu» button appended to navigation screens. */
export function buildMainMenuBackButton(user: User): KeyboardButtonDto {
  return {
    title: MAIN_MENU_TEXTS[menuLanguage(user)].back,
    callbackData: MAIN_MENU_HOME_CALLBACK,
  };
}

/**
 * Whether a plugin reply is a navigation screen (design D3): explicitly
 * marked with `navigation: true` or editing the message in place
 * (`editLast: true`). String replies are terminal and never navigation.
 */
export function isNavigationReply(reply: BotPluginReply): boolean {
  return (
    typeof reply !== 'string' &&
    (reply.editLast === true || reply.navigation === true)
  );
}

/**
 * Appends the automatic «Back to main menu» button as the last button of a
 * navigation reply (before `buttonsSchema` validation, so the dispatcher's
 * 12-button cap accounts for it). A reply without buttons gets it as the
 * only button.
 */
export function appendMainMenuBackButton(
  reply: BotPluginReply,
  user: User,
): BotPluginReply {
  const back = buildMainMenuBackButton(user);
  if (typeof reply === 'string') {
    return { text: reply, buttons: [back] };
  }
  return { ...reply, buttons: [...(reply.buttons ?? []), back] };
}
