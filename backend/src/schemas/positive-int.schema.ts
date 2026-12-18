import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Requires an integer ≥ 1 (seats, passenger counts, option values). */
export const positiveIntSchema = (field: string) =>
  z
    .unknown()
    .check((ctx) => {
      const { value } = ctx;
      if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
        ctx.issues.push({
          code: 'custom',
          input: value,
          message: ERROR_MESSAGES.VALIDATION_POSITIVE_INT(field),
        });
      }
    })
    .transform((value) => value as number);
