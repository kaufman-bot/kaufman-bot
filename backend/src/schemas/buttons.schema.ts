import type { ZodError } from 'zod';
import { z } from 'zod';
import {
  MAX_BUTTONS,
  MAX_TITLE_LENGTH,
} from '../constants/buttons.constants.js';
import { MAX_CALLBACK_LENGTH } from '../constants/chat.constants.js';
import type { KeyboardButtonDto } from '../crud/dto/keyboard.dto.js';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Raw shape accepted from callers before the per-field checks. */
type RawButtonLike = {
  title?: unknown;
  callbackData?: unknown;
};

/**
 * The ordered `buttons` array attached to a bot reply or a preset, parsed
 * on the service entry point. `undefined`/`null` and an empty array count
 * as "no buttons supplied" — the caller decides whether that alone is
 * enough; otherwise the schema enforces 1..MAX_BUTTONS items, each an
 * object with a non-empty trimmed `title` (raw length ≤ MAX_TITLE_LENGTH)
 * and a non-empty trimmed `callbackData` (raw length ≤ MAX_CALLBACK_LENGTH),
 * and stores the canonical `{ title, callbackData }` shape trimmed, in the
 * caller's order, dropping unknown extra fields. Absent or empty input
 * yields `null` so the `Message.buttons` column stays null instead of an
 * empty array.
 */
export const buttonsSchema = z
  .unknown()
  .check((ctx) => {
    const value = ctx.value;
    if (value === undefined || value === null) {
      return;
    }
    if (!Array.isArray(value)) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.BUTTONS_NOT_ARRAY,
      });
      return;
    }
    if (value.length === 0) {
      return;
    }
    if (value.length > MAX_BUTTONS) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.BUTTONS_TOO_MANY(MAX_BUTTONS),
      });
      return;
    }
    value.forEach((raw, index) => {
      if (!raw || typeof raw !== 'object') {
        ctx.issues.push({
          code: 'custom',
          input: raw,
          path: [index],
          message: ERROR_MESSAGES.BUTTON_ITEM_SHAPE(index),
        });
        return;
      }
      const { title, callbackData } = raw as RawButtonLike;
      if (typeof title !== 'string' || title.trim().length === 0) {
        ctx.issues.push({
          code: 'custom',
          input: title,
          path: [index, 'title'],
          message: ERROR_MESSAGES.BUTTON_TITLE_EMPTY(index),
        });
        return;
      }
      if (title.length > MAX_TITLE_LENGTH) {
        ctx.issues.push({
          code: 'custom',
          input: title,
          path: [index, 'title'],
          message: ERROR_MESSAGES.BUTTON_TITLE_TOO_LONG(
            index,
            MAX_TITLE_LENGTH,
          ),
        });
        return;
      }
      if (
        typeof callbackData !== 'string' ||
        callbackData.trim().length === 0
      ) {
        ctx.issues.push({
          code: 'custom',
          input: callbackData,
          path: [index, 'callbackData'],
          message: ERROR_MESSAGES.BUTTON_CALLBACK_EMPTY(index),
        });
        return;
      }
      if (callbackData.length > MAX_CALLBACK_LENGTH) {
        ctx.issues.push({
          code: 'custom',
          input: callbackData,
          path: [index, 'callbackData'],
          message: ERROR_MESSAGES.BUTTON_CALLBACK_TOO_LONG(
            index,
            MAX_CALLBACK_LENGTH,
          ),
        });
      }
    });
  })
  .transform((value): KeyboardButtonDto[] | null => {
    if (!Array.isArray(value) || value.length === 0) {
      return null;
    }
    return value.map((raw) => {
      const { title, callbackData } = raw as {
        title: string;
        callbackData: string;
      };
      return { title: title.trim(), callbackData: callbackData.trim() };
    });
  });

/**
 * Error code of the first buttons issue, resolved from the path the
 * checks attach (`[index]` for the item shape, `[index, field]` for a
 * field rule) and from the message text for the two top-level rules.
 */
export function buttonsErrorCode(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return ERROR_CODES.INTERNAL_SERVER_ERROR;
  }
  const index = issue.path[0];
  if (typeof index !== 'number') {
    return issue.message === ERROR_MESSAGES.BUTTONS_NOT_ARRAY
      ? ERROR_CODES.BUTTONS_NOT_ARRAY
      : ERROR_CODES.BUTTONS_TOO_MANY;
  }
  const field = issue.path[1];
  if (field === 'title') {
    return issue.message ===
      ERROR_MESSAGES.BUTTON_TITLE_TOO_LONG(index, MAX_TITLE_LENGTH)
      ? ERROR_CODES.BUTTON_TITLE_TOO_LONG
      : ERROR_CODES.BUTTON_TITLE_EMPTY;
  }
  if (field === 'callbackData') {
    return issue.message ===
      ERROR_MESSAGES.BUTTON_CALLBACK_TOO_LONG(index, MAX_CALLBACK_LENGTH)
      ? ERROR_CODES.BUTTON_CALLBACK_TOO_LONG
      : ERROR_CODES.BUTTON_CALLBACK_EMPTY;
  }
  return ERROR_CODES.BUTTON_ITEM_SHAPE;
}
