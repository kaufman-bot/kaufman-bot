import { Injectable, Logger } from '@nestjs/common';
import type { TelegramSender } from '../../../interfaces/telegram-sender.interface.js';
import { TelegramLoginService } from '../../services/telegram-login.service.js';
import { TelegramSenderRegistry } from '../../services/telegram-sender-registry.service.js';
import type {
  TelegramBotUpdateContext,
  TelegramBotUpdateHandler,
} from '../telegram-bot-handler.interface.js';

/** Short timeout (ms) for bot replies so a slow Telegram API can't hang a webhook. */
export const AUTH_REPLY_TIMEOUT_MS = 3000;

const SUCCESS_REPLY =
  '✅ Вход выполнен. Вернитесь на сайт — браузер авторизуется автоматически.';
const ERROR_REPLY =
  '⚠️ Ссылка для входа недействительна или истекла. Создайте новую на сайте.';
const HINT_REPLY =
  'Откройте сайт и нажмите «Войти с помощью Telegram», чтобы войти.';

/** Rejects when the promise does not settle within `ms` milliseconds. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Telegram reply timed out after ${ms} ms`)),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Handler for updates sent to `AUTH` (login) bots and for `/start <hash>`
 * confirmations of `MIXED` bots. `/start <hash>` confirms the browser login
 * session through `TelegramLoginService` and replies with success/error; any
 * other text or a button press gets a short hint. Responses are best-effort
 * and time-limited — a Telegram delivery failure never fails or rolls back an
 * already confirmed login. Chat services and content plugins are not involved.
 */
@Injectable()
export class TelegramAuthPlugin implements TelegramBotUpdateHandler {
  readonly pluginType = 'AUTH' as const;
  private readonly logger = new Logger(TelegramAuthPlugin.name);

  constructor(
    private readonly login: TelegramLoginService,
    private readonly senders: TelegramSenderRegistry,
  ) {}

  async handle({
    botId,
    botToken,
    update,
  }: TelegramBotUpdateContext): Promise<void> {
    const sender = this.senders.getOrCreateSender(botId, botToken);

    if (update.callback_query) {
      const cq = update.callback_query;
      await this.answerCallbackBestEffort(sender, cq.id);
      const chatId = String(cq.message?.chat?.id ?? cq.from?.id ?? '');
      if (chatId) {
        await this.sendBestEffort(sender, chatId, HINT_REPLY);
      }
      return;
    }

    const message = update.message;
    if (!message?.text) return;

    const chatId = String(message.chat.id);
    const text = message.text.trim();
    if (text.startsWith('/start ')) {
      const payload = text.slice(7).trim();
      if (payload) {
        const telegramUserId = String(message.from?.id ?? message.chat.id);
        await this.confirmAndReply(
          sender,
          chatId,
          botId,
          payload,
          telegramUserId,
        );
        return;
      }
    }

    await this.sendBestEffort(sender, chatId, HINT_REPLY);
  }

  private async confirmAndReply(
    sender: TelegramSender,
    chatId: string,
    botId: string,
    payload: string,
    telegramUserId: string,
  ): Promise<void> {
    let reply = SUCCESS_REPLY;
    try {
      await this.login.confirmLogin(botId, payload, telegramUserId, chatId);
    } catch (err) {
      this.logger.warn(`Telegram login confirmation failed: ${String(err)}`);
      reply = ERROR_REPLY;
    }
    await this.sendBestEffort(sender, chatId, reply);
  }

  private async sendBestEffort(
    sender: TelegramSender,
    chatId: string,
    text: string,
  ): Promise<void> {
    try {
      await withTimeout(
        sender.sendMessage(chatId, text),
        AUTH_REPLY_TIMEOUT_MS,
      );
    } catch (err) {
      this.logger.warn(`Failed to send auth bot reply: ${String(err)}`);
    }
  }

  private async answerCallbackBestEffort(
    sender: TelegramSender,
    callbackQueryId: string,
  ): Promise<void> {
    try {
      await withTimeout(
        sender.answerCallbackQuery(callbackQueryId),
        AUTH_REPLY_TIMEOUT_MS,
      );
    } catch (err) {
      this.logger.warn(`Failed to answer auth bot callback: ${String(err)}`);
    }
  }
}
