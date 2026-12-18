import { z } from 'zod';
import { MAX_BOT_USERNAME_LENGTH } from '../constants/telegram-bot.constants.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * Bot username: `null` passes through (the update path uses it to clear
 * the column); absent/blank handles (after stripping the leading `@`)
 * normalize to `undefined`; a too-long handle rejects with the verbatim
 * `TELEGRAM_BOT_USERNAME_TOO_LONG` message.
 */
export const botUsernameSchema = z
  .unknown()
  .transform((value) => {
    if (value === undefined || value === null) {
      return value as undefined | null;
    }
    const trimmed = (value as string).trim().replace(/^@/, '');
    return trimmed === '' ? undefined : trimmed;
  })
  .check((ctx) => {
    const normalized = ctx.value;
    if (
      typeof normalized === 'string' &&
      normalized.length > MAX_BOT_USERNAME_LENGTH
    ) {
      ctx.issues.push({
        code: 'custom',
        input: normalized,
        message: ERROR_MESSAGES.TELEGRAM_BOT_USERNAME_TOO_LONG(
          MAX_BOT_USERNAME_LENGTH,
        ),
      });
    }
  });
