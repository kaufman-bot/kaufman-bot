import { Injectable } from '@nestjs/common';
import { InlineKeyboard } from 'grammy';
import type { KeyboardButtonDto } from '../../crud/dto/keyboard.dto.js';
import type { TelegramSender } from '../../interfaces/telegram-sender.interface.js';
import { createTelegramBot } from './telegram-bot.factory.js';

/** Builds a Telegram inline keyboard from plugin/operator buttons. */
function buildInlineKeyboard(
  buttons?: KeyboardButtonDto[],
): InlineKeyboard | undefined {
  if (!buttons?.length) return undefined;
  const markup = new InlineKeyboard();
  for (const btn of buttons) {
    markup.text(btn.title, btn.callbackData).row();
  }
  return markup;
}

/**
 * Shared lazy registry of grammY-backed `TelegramSender` instances keyed by
 * `TelegramBot.id` and recreated on token change. Used by both the chat
 * bridge (outgoing replies and `/start` binding) and domain plugins that
 * answer Telegram updates directly (e.g. the `AUTH` login plugin).
 */
@Injectable()
export class TelegramSenderRegistry {
  /** Lazy cache of sender instances, invalidated when token changes. */
  private readonly senders = new Map<
    string,
    { token: string; sender: TelegramSender }
  >();

  /**
   * Returns a cached `TelegramSender` for the given bot, creating one if the
   * token has changed or no sender exists yet.
   */
  getOrCreateSender(botId: string, token: string): TelegramSender {
    const cached = this.senders.get(botId);
    if (cached && cached.token === token) {
      return cached.sender;
    }

    const sender = this.createSender(token);
    this.senders.set(botId, { token, sender });
    return sender;
  }

  /**
   * Factory method (protected for testability). Creates a grammy-backed
   * `TelegramSender`.
   */
  protected createSender(token: string): TelegramSender {
    const bot = createTelegramBot(token, 'message sender');
    return {
      async sendMessage(
        chatId: string,
        text: string,
        buttons?: KeyboardButtonDto[],
        replyToMessageId?: number,
      ): Promise<number | null> {
        const reply_markup = buildInlineKeyboard(buttons);
        const options: {
          reply_markup?: InlineKeyboard;
          reply_to_message_id?: number;
        } = {};
        if (reply_markup) {
          options.reply_markup = reply_markup;
        }
        if (replyToMessageId !== undefined) {
          options.reply_to_message_id = replyToMessageId;
        }
        const sent = await bot.api.sendMessage(
          chatId,
          text,
          Object.keys(options).length ? options : undefined,
        );
        return sent.message_id;
      },
      async editMessageText(
        chatId: string,
        telegramMessageId: number,
        text: string,
        buttons?: KeyboardButtonDto[],
      ): Promise<void> {
        const reply_markup = buildInlineKeyboard(buttons);
        const options: { reply_markup?: InlineKeyboard } = {};
        if (reply_markup) {
          options.reply_markup = reply_markup;
        }
        await bot.api.editMessageText(
          chatId,
          telegramMessageId,
          text,
          Object.keys(options).length ? options : undefined,
        );
      },
      async answerCallbackQuery(callbackQueryId: string): Promise<void> {
        await bot.api.answerCallbackQuery(callbackQueryId);
      },
    };
  }

  /**
   * Invalidates the cached sender for a bot (called when token changes).
   */
  invalidateSender(botId: string): void {
    this.senders.delete(botId);
  }
}
