import { z } from 'zod';
import { MAX_CONTENT_LENGTH } from '../constants/chat.constants.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * Operator reply content (mock-bot console): trimmed and within the same
 * limit, but allowed to be empty when the reply carries buttons instead —
 * the "text or buttons" rule is enforced by `MockBotService.replyAsBot`,
 * which parses the reply's content and buttons with this schema and
 * `buttonsSchema`.
 */
export const replyContentSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value : ''),
  z
    .string()
    .trim()
    .max(
      MAX_CONTENT_LENGTH,
      ERROR_MESSAGES.MOCK_REPLY_TOO_LONG(MAX_CONTENT_LENGTH),
    ),
);
