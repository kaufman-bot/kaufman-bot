import type { ZodError } from 'zod';
import { z } from 'zod';
import { MAX_PRESET_NAME_LENGTH } from '../constants/button-presets.constants.js';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Preset name: trimmed, non-empty, at most `MAX_PRESET_NAME_LENGTH`. */
export const presetNameSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.PRESET_NAME_EMPTY,
      });
      return;
    }
    if (trimmed.length > MAX_PRESET_NAME_LENGTH) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.PRESET_NAME_TOO_LONG(MAX_PRESET_NAME_LENGTH),
      });
    }
  })
  .transform((value) => (value as string).trim());

/** Resolves the error code by the schema's verbatim message. */
export const presetNameErrorCode = (error: ZodError): string =>
  error.issues[0]?.message ===
  ERROR_MESSAGES.PRESET_NAME_TOO_LONG(MAX_PRESET_NAME_LENGTH)
    ? ERROR_CODES.PRESET_NAME_TOO_LONG
    : ERROR_CODES.PRESET_NAME_EMPTY;
