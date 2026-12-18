import type { ZodError } from 'zod';
import { z } from 'zod';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * Trims and requires a non-empty string; `maxLength` caps the trimmed length
 * when given (dictionary names use 100, license plates are uncapped). A
 * non-string value fails with the same "non-empty" message, matching the
 * helper contract this schema reimplements.
 */
export const nonEmptyStringSchema = (field: string, maxLength?: number) =>
  z
    .unknown()
    .check((ctx) => {
      const { value } = ctx;
      if (typeof value !== 'string' || value.trim().length === 0) {
        ctx.issues.push({
          code: 'custom',
          input: value,
          message: ERROR_MESSAGES.VALIDATION_NON_EMPTY_STRING(field),
        });
        return;
      }
      if (maxLength !== undefined && value.trim().length > maxLength) {
        ctx.issues.push({
          code: 'custom',
          input: value,
          message: ERROR_MESSAGES.VALIDATION_MAX_LENGTH(field, maxLength),
        });
      }
    })
    .transform((value) => (value as string).trim());

/**
 * Resolves the error code by which message the schema produced: the length
 * cap only exists when `maxLength` was given, everything else is the
 * non-empty violation.
 */
export const nonEmptyStringErrorCode =
  (field: string, maxLength?: number) =>
  (error: ZodError): string => {
    const message = error.issues[0]?.message;
    if (
      maxLength !== undefined &&
      message === ERROR_MESSAGES.VALIDATION_MAX_LENGTH(field, maxLength)
    ) {
      return ERROR_CODES.VALIDATION_MAX_LENGTH;
    }
    return ERROR_CODES.VALIDATION_NON_EMPTY_STRING;
  };
