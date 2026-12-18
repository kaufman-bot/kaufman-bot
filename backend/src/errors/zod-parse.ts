import { ZodError, type ZodType } from 'zod';
import { ValidationError } from './app-error.js';

/**
 * Entry point for schema-based validation: parses `value` against `schema`
 * and turns a failure into a domain `ValidationError` carrying the first
 * issue's message. Services call this at the top of the public method that
 * receives the raw input. `code` identifies the rule for clients (see
 * error-codes.ts) — either a fixed code, or a resolver for schemas that
 * cover several rules (e.g. an empty value vs a bad value). The message
 * text itself comes from the schema, whose messages are defined with the
 * error-messages constants.
 */
export function parseOrThrow<T>(
  schema: ZodType<T>,
  value: unknown,
  code: string | ((error: ZodError) => string),
): T {
  const result = schema.safeParse(value);
  if (result.success) {
    return result.data;
  }
  const issue = result.error.issues[0];
  throw new ValidationError(
    typeof code === 'function' ? code(result.error) : code,
    issue ? issue.message : 'Validation failed',
  );
}
