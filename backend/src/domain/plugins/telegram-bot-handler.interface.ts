import type { Update } from 'grammy/types';
import type { TelegramBotPluginType } from '../../generated/prisma/client.js';

/**
 * Provider token collecting every registered handler for a Telegram bot
 * plugin type. The chat bridge itself implements the `CHAT` path and the
 * chat part of `MIXED`; `AUTH` (and the login confirmation of `MIXED`) is
 * handled by services registered under this token in `AppModule`.
 */
export const TELEGRAM_BOT_UPDATE_HANDLERS = Symbol(
  'TELEGRAM_BOT_UPDATE_HANDLERS',
);

/** Bot data and the incoming update passed to a plugin-type handler. */
export interface TelegramBotUpdateContext {
  botId: string;
  botToken: string;
  botName: string;
  update: Update;
}

/** Contract for a handler of updates addressed to a bot plugin type. */
export interface TelegramBotUpdateHandler {
  readonly pluginType: TelegramBotPluginType;
  handle(context: TelegramBotUpdateContext): Promise<void>;
}
