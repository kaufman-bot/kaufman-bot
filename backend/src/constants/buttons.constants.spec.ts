import { describe, expect, it } from 'vitest';
import { MAX_BUTTONS, MAX_TITLE_LENGTH } from './buttons.constants.js';

describe('buttons.constants', () => {
  it('exposes the Telegram keyboard limits used by buttons.schema', () => {
    expect(MAX_BUTTONS).toBe(12);
    expect(MAX_TITLE_LENGTH).toBe(64);
  });
});
