import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';
import type { TelegramBotPluginType } from '../generated/prisma/enums.js';

/**
 * Bot plugin type: only the routing kinds known to the backend pass;
 * anything else rejects with the verbatim `TELEGRAM_BOT_PLUGIN_TYPE_INVALID`
 * message.
 */
export const botPluginTypeSchema = z
  .unknown()
  .check((ctx) => {
    if (ctx.value !== 'CHAT' && ctx.value !== 'AUTH' && ctx.value !== 'MIXED') {
      ctx.issues.push({
        code: 'custom',
        input: ctx.value,
        message: ERROR_MESSAGES.TELEGRAM_BOT_PLUGIN_TYPE_INVALID,
      });
    }
  })
  .transform((value) => value as TelegramBotPluginType);
