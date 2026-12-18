import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Requires a real boolean (flags like isActive are not truthiness-coerced). */
export const booleanSchema = (field: string) =>
  z
    .unknown()
    .check((ctx) => {
      if (typeof ctx.value !== 'boolean') {
        ctx.issues.push({
          code: 'custom',
          input: ctx.value,
          message: ERROR_MESSAGES.VALIDATION_BOOLEAN(field),
        });
      }
    })
    .transform((value) => value as boolean);
