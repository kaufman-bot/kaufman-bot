import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Requires an integer ≥ 0 (counts, distances, surcharges, sort orders). */
export const nonNegativeIntSchema = (field: string) =>
  z
    .unknown()
    .check((ctx) => {
      const { value } = ctx;
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        ctx.issues.push({
          code: 'custom',
          input: value,
          message: ERROR_MESSAGES.VALIDATION_NON_NEGATIVE_INT(field),
        });
      }
    })
    .transform((value) => value as number);
