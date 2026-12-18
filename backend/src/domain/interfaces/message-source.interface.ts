/**
 * Transport source of an inbound user message. The web chat is the default;
 * the Telegram bridge passes the bot name so the snapshot records which bot
 * received the message, plus the Telegram `message_id` so later replies can
 * reference the exact message (design D1: USER = source channel + snapshot).
 */
export type MessageSource =
  | { channel: 'WEB' }
  | {
      channel: 'TELEGRAM';
      botName: string;
      telegramMessageId: number | null;
    };
