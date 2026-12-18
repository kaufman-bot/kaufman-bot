import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * API key presented to the login endpoint: a non-empty string after
 * trimming. Anything that is not a string degrades to an empty string so
 * the validator rejects it with the canonical message (mirrors the
 * original guard that collapsed missing/typed-wrong keys to one 400).
 */
export const apiKeySchema = z.preprocess(
  (value) => (typeof value === 'string' ? value : ''),
  z.string().trim().min(1, ERROR_MESSAGES.AUTH_API_KEY_REQUIRED),
);
