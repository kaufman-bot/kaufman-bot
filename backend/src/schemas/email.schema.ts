import { z } from 'zod';
import { AUTH_EMAIL_PATTERN } from '../constants/auth.constants.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * E-mail of an account: trimmed, lowercased, matching the shared shape.
 * Anything that is not a string degrades to an empty string so the
 * validator rejects it with the canonical message (mirrors the original
 * normalizeEmail guard).
 */
export const emailSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.toLowerCase() : ''),
  z
    .string()
    .trim()
    .regex(AUTH_EMAIL_PATTERN, ERROR_MESSAGES.AUTH_EMAIL_INVALID),
);
