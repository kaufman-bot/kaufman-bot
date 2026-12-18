import type { ZodError } from 'zod';
import { z } from 'zod';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * `featureServiceIds` of a car create/update: an array of non-empty id
 * strings, deduplicated preserving the first-occurrence order.
 */
export const taxiCarFeatureIdsSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    if (!Array.isArray(value)) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.TAXI_CAR_FEATURE_IDS_INVALID,
      });
      return;
    }
    if (value.some((id) => typeof id !== 'string' || id.length === 0)) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.TAXI_CAR_FEATURE_IDS_EMPTY,
      });
    }
  })
  .transform((value) => [...new Set(value as string[])]);

/** Resolves the error code by the schema's verbatim message. */
export const taxiCarFeatureIdsErrorCode = (error: ZodError): string =>
  error.issues[0]?.message === ERROR_MESSAGES.TAXI_CAR_FEATURE_IDS_INVALID
    ? ERROR_CODES.TAXI_CAR_FEATURE_IDS_INVALID
    : ERROR_CODES.TAXI_CAR_FEATURE_IDS_EMPTY;
