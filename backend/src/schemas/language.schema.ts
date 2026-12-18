import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';
import type { Language } from '../generated/prisma/enums.js';
import { SUPPORTED_LANGUAGES } from '../utils/language.js';

/**
 * Active language of a profile: trimmed, case insensitive, must be one of
 * the supported codes. An absent (`undefined`) or `null` selector resolves
 * to `fallback` — the stored language of the account.
 */
export function languageSchema(fallback: Language) {
  return z
    .string()
    .trim()
    .toLowerCase()
    .refine(
      (value): value is Language =>
        (SUPPORTED_LANGUAGES as readonly string[]).includes(value),
      {
        error: () =>
          ERROR_MESSAGES.AUTH_LANGUAGE_UNSUPPORTED([...SUPPORTED_LANGUAGES]),
      },
    )
    .nullish()
    .transform((value) => value ?? fallback);
}
