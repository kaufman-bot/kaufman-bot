import { z } from 'zod';
import { MIN_PASSWORD_LENGTH } from '../constants/auth.constants.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * Registration password: at least {@link MIN_PASSWORD_LENGTH} characters
 * after trimming (the stored value is the trimmed one, hashed later).
 * Anything that is not a string degrades to an empty string so the
 * validator rejects it with the canonical message.
 */
export const passwordSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value : ''),
  z
    .string()
    .trim()
    .min(
      MIN_PASSWORD_LENGTH,
      ERROR_MESSAGES.AUTH_PASSWORD_TOO_SHORT(MIN_PASSWORD_LENGTH),
    ),
);
