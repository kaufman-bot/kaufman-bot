import type { ZodError } from 'zod';
import { z } from 'zod';
import { MAX_CONTENT_LENGTH } from '../constants/chat.constants.js';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * User message content: trimmed, non-empty and within the shared
 * MAX_CONTENT_LENGTH limit. A non-string value is treated as empty,
 * mirroring the previous `typeof content === 'string'` guard.
 */
export const messageContentSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value : ''),
  z
    .string()
    .trim()
    .min(1, ERROR_MESSAGES.CHAT_MESSAGE_EMPTY)
    .max(
      MAX_CONTENT_LENGTH,
      ERROR_MESSAGES.CHAT_MESSAGE_TOO_LONG(MAX_CONTENT_LENGTH),
    ),
);

/**
 * Error code of the first message-content issue: an empty content and an
 * oversized one are two rules with distinct codes sharing one schema.
 */
export function messageContentErrorCode(error: ZodError): string {
  const message = error.issues[0]?.message ?? '';
  return message === ERROR_MESSAGES.CHAT_MESSAGE_EMPTY
    ? ERROR_CODES.CHAT_MESSAGE_EMPTY
    : ERROR_CODES.CHAT_MESSAGE_TOO_LONG;
}
