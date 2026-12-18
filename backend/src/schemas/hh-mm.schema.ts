import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Requires a `"HH:MM"` time string in the 00:00..23:59 range. */
export const hhMmSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.VALIDATION_HH_MM,
      });
    }
  })
  .transform((value) => value as string);
