import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ValidationError } from './app-error.js';
import { parseOrThrow } from './zod-parse.js';

describe('parseOrThrow', () => {
  it('returns the parsed (transformed) data on success', () => {
    const schema = z.object({
      email: z.string().trim(),
      label: z.string().min(1),
    });
    expect(
      parseOrThrow(schema, { email: '  a@b.co  ', label: 'ok' }, 'X_INVALID'),
    ).toEqual({ email: 'a@b.co', label: 'ok' });
  });

  it('throws a ValidationError carrying the first issue message and the code', () => {
    const schema = z.object({
      a: z.string().min(5, 'A must be longer'),
      b: z.string().min(5, 'B must be longer'),
    });

    let caught: unknown;
    try {
      parseOrThrow(schema, { a: 'x', b: 'y' }, 'OBJ_INVALID');
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    const error = caught as ValidationError;
    expect(error.kind).toBe('VALIDATION');
    expect(error.code).toBe('OBJ_INVALID');
    expect(error.message).toBe('A must be longer');
  });
});
