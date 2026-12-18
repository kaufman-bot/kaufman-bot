import type { ZodError } from 'zod';
import { z } from 'zod';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/** Checks the trimmed string against Node's IANA time zone database. */
function isIanaTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * IANA time zone of a profile: trimmed, validated via `Intl`. `null` and
 * `undefined` pass through unchanged — the caller decides between keeping
 * the stored value and clearing it. An empty string and unknown zones are
 * rejected with the shared texts.
 */
export const timezoneSchema = z
  .string()
  .trim()
  .min(1, ERROR_MESSAGES.AUTH_TIMEZONE_EMPTY)
  .refine(isIanaTimeZone, {
    error: (issue) => ERROR_MESSAGES.AUTH_TIMEZONE_INVALID(String(issue.input)),
  })
  .nullish();

/**
 * Error code of the first timezone issue: an empty string and an unknown
 * zone are two rules with distinct codes (`AUTH_TIMEZONE_EMPTY` vs
 * `AUTH_TIMEZONE_INVALID`) sharing one schema.
 */
export function timezoneErrorCode(error: ZodError): string {
  const message = error.issues[0]?.message ?? '';
  return message === ERROR_MESSAGES.AUTH_TIMEZONE_EMPTY
    ? ERROR_CODES.AUTH_TIMEZONE_EMPTY
    : ERROR_CODES.AUTH_TIMEZONE_INVALID;
}
