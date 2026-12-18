import type { ZodError } from 'zod';
import { z } from 'zod';
import { MAX_CALLBACK_LENGTH } from '../constants/chat.constants.js';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * Payload of a pressed inline keyboard button: trimmed, non-empty and
 * within the Telegram callback-data limit. A non-string value is treated
 * as empty, mirroring the previous `typeof === 'string'` guard.
 */
export const callbackDataSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value : ''),
  z
    .string()
    .trim()
    .min(1, ERROR_MESSAGES.CHAT_CALLBACK_EMPTY)
    .max(
      MAX_CALLBACK_LENGTH,
      ERROR_MESSAGES.CHAT_CALLBACK_TOO_LONG(MAX_CALLBACK_LENGTH),
    ),
);

/**
 * Error code of the first callback-data issue: an empty payload and an
 * oversized one are two rules with distinct codes sharing one schema.
 */
export function callbackDataErrorCode(error: ZodError): string {
  const message = error.issues[0]?.message ?? '';
  return message === ERROR_MESSAGES.CHAT_CALLBACK_EMPTY
    ? ERROR_CODES.CHAT_CALLBACK_EMPTY
    : ERROR_CODES.CHAT_CALLBACK_TOO_LONG;
}
