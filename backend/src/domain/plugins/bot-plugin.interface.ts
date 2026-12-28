import type { KeyboardButtonDto } from '../../crud/dto/keyboard.dto.js';
import type { User } from '../../generated/prisma/client.js';
import type { Language } from '../../generated/prisma/enums.js';

/**
 * Provider token collecting every registered bot plugin. Plugins are bound
 * with `{ provide: BOT_PLUGINS, useClass: ... }` multi-providers in
 * AppModule; the order of those bindings is the dispatch priority — the
 * first plugin whose canHandle matches handles the user message.
 */
export const BOT_PLUGINS = Symbol('BOT_PLUGINS');

/**
 * Where an inbound message came from: typed text or a pressed inline button
 * (whose payload arrives as the content). Mirrors `MessageKind`.
 */
export type BotPluginSourceKind = 'TEXT' | 'BUTTON';

/** Data a plugin receives when handling a user message. */
export interface BotPluginContext {
  /** The authenticated user who sent the message (includes `timezone`). */
  user: User;
  /** Message text after trimming, or the payload of the pressed button. */
  content: string;
  /** Whether `content` is typed text or a button payload. */
  kind: BotPluginSourceKind;
}

/**
 * Reply of a plugin: plain text, or text carrying an inline keyboard. Buttons
 * are validated and normalized by the dispatcher before they are stored.
 */
export type BotPluginReply =
  | string
  | {
      /** Reply text shown above the buttons. */
      text: string;
      /** Inline keyboard sent with the reply (optional). */
      buttons?: KeyboardButtonDto[];
      /**
       * Edit-in-place request (design D12): rewrite the conversation's latest
       * BOT message (text + buttons) instead of creating a new one. The
       * dispatcher falls back to a regular new message when there is no BOT
       * message to edit; string replies never edit.
       */
      editLast?: boolean;
      /**
       * Marks the reply as a navigation screen of the plugin (design D3): the
       * dispatcher automatically appends the localized «Back to main menu»
       * button. Any `editLast` reply is a navigation screen too; terminal
       * replies (receipts, cancellations, errors) stay strings without it.
       */
      navigation?: boolean;
    };

/** Data a plugin receives when its menu item is pressed. */
export interface BotPluginMenuContext {
  /** The authenticated user who pressed the menu button. */
  user: User;
}

/**
 * Declaration of a plugin's item in the bot's main menu (design D2): the
 * localized button title and the way to open the plugin's start screen.
 */
export interface BotPluginMenuEntry {
  /** Button title in the main menu for every supported language. */
  title: Record<Language, string>;
  /** Computes the plugin's start screen opened from the main menu. */
  open(context: BotPluginMenuContext): Promise<BotPluginReply> | BotPluginReply;
}

/**
 * Contract every bot plugin implements. A plugin reacts to user messages:
 * `canHandle` decides whether the plugin matches a message, `handle`
 * computes the reply that is sent to the user as a bot message.
 */
export interface BotPlugin {
  /** Human-readable plugin name used in logs. */
  readonly name: string;
  /**
   * Main-menu item of the plugin (optional, design D2). Plugins without it
   * keep working as before and are absent from the main menu.
   */
  readonly menu?: BotPluginMenuEntry;
  /**
   * Whether the plugin also reacts to pressed inline buttons. Absent means
   * false: button messages are never dispatched to such a plugin, which keeps
   * a button payload that collides with another plugin's trigger silent.
   */
  readonly handlesCallbacks?: boolean;
  /**
   * Whether the plugin reacts to the given (already trimmed) message of the
   * given kind. Implementations may ignore `kind` (text-only plugins).
   */
  canHandle(content: string, kind: BotPluginSourceKind): boolean;
  /** Computes the reply for a matched message. */
  handle(context: BotPluginContext): Promise<BotPluginReply> | BotPluginReply;
}
