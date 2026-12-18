import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from './error-codes.js';
import { ERROR_MESSAGES } from './error-messages.js';

describe('error messages table', () => {
  it('has a message for every code and no orphan messages', () => {
    const codeKeys = Object.keys(ERROR_CODES);
    const messageKeys = Object.keys(ERROR_MESSAGES);

    expect(codeKeys.filter((key) => !(key in ERROR_MESSAGES))).toEqual([]);
    expect(messageKeys.filter((key) => !(key in ERROR_CODES))).toEqual([]);
  });
});
