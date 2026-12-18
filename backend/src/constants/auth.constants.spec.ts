import { describe, expect, it } from 'vitest';
import {
  AUTH_EMAIL_PATTERN,
  DEFAULT_KEY_NAME,
  MIN_PASSWORD_LENGTH,
} from './auth.constants.js';

describe('auth constants', () => {
  it('keep the registration defaults', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(DEFAULT_KEY_NAME).toBe('Default key');
  });

  it('expose the e-mail shape used by validation', () => {
    expect(AUTH_EMAIL_PATTERN.test('user@example.com')).toBe(true);
    expect(AUTH_EMAIL_PATTERN.test('no-at-sign')).toBe(false);
    expect(AUTH_EMAIL_PATTERN.test('user@')).toBe(false);
  });
});
