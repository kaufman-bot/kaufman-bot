import { describe, expect, it } from 'vitest';
import { MAX_CALLBACK_LENGTH, MAX_CONTENT_LENGTH } from './chat.constants.js';

describe('chat constants', () => {
  it('keep the transport limits', () => {
    expect(MAX_CONTENT_LENGTH).toBe(4000);
    expect(MAX_CALLBACK_LENGTH).toBe(256);
  });
});
