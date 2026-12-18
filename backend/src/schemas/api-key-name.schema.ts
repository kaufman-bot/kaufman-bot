import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Key display name: trimmed and non-empty (`Key name is required`). */
export const apiKeyNameSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.API_KEY_NAME_REQUIRED,
      });
    }
  })
  .transform((value) => (value as string).trim());
