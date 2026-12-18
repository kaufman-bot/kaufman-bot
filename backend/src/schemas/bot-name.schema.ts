import type { ZodError } from 'zod';
import { z } from 'zod';
import { MAX_BOT_NAME_LENGTH } from '../constants/telegram-bot.constants.js';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Bot display name: trimmed, non-empty, at most `MAX_BOT_NAME_LENGTH`. */
export const botNameSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.TELEGRAM_BOT_NAME_EMPTY,
      });
      return;
    }
    if (trimmed.length > MAX_BOT_NAME_LENGTH) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.TELEGRAM_BOT_NAME_TOO_LONG(MAX_BOT_NAME_LENGTH),
      });
    }
  })
  .transform((value) => (value as string).trim());

/** Resolves the error code by the schema's verbatim message. */
export const botNameErrorCode = (error: ZodError): string =>
  error.issues[0]?.message ===
  ERROR_MESSAGES.TELEGRAM_BOT_NAME_TOO_LONG(MAX_BOT_NAME_LENGTH)
    ? ERROR_CODES.TELEGRAM_BOT_NAME_TOO_LONG
    : ERROR_CODES.TELEGRAM_BOT_NAME_EMPTY;
