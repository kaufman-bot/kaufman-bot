import { z } from 'zod';
import { ISO_8601 } from '../constants/api-key.constants.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * Key expiry: absent/empty means "never expires" (`null`); anything that
 * is not an ISO-8601 date-time string (or not a real date) rejects with
 * the verbatim `API_KEY_EXPIRES_AT_INVALID` message.
 */
export const apiKeyExpiresAtSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    if (value === undefined || value === null || value === '') {
      return;
    }
    if (
      typeof value !== 'string' ||
      !ISO_8601.test(value) ||
      Number.isNaN(new Date(value).getTime())
    ) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.API_KEY_EXPIRES_AT_INVALID,
      });
    }
  })
  .transform((value) =>
    value === undefined || value === null || value === ''
      ? null
      : new Date(value as string),
  );
