import { describe, expect, it } from 'vitest';
import { storedButtonsSchema } from './stored-buttons.schema.js';

describe('storedButtonsSchema (stored read path)', () => {
  it('returns null for null / undefined / non-array / empty inputs', () => {
    expect(storedButtonsSchema.parse(null)).toBeNull();
    expect(storedButtonsSchema.parse(undefined)).toBeNull();
    expect(storedButtonsSchema.parse({})).toBeNull();
    expect(storedButtonsSchema.parse('string')).toBeNull();
    expect(storedButtonsSchema.parse([])).toBeNull();
  });

  it('returns null if any entry is missing a valid title/callbackData', () => {
    expect(storedButtonsSchema.parse([{ title: 'ok' }])).toBeNull();
    expect(storedButtonsSchema.parse([{ callbackData: 'ok' }])).toBeNull();
    expect(
      storedButtonsSchema.parse([{ title: 42, callbackData: 'ok' }]),
    ).toBeNull();
    expect(storedButtonsSchema.parse(['not an object'])).toBeNull();
  });

  it('passes through a well-formed array verbatim (no trim, drops extra fields)', () => {
    const value = [
      { title: 'one', callbackData: 'cb1', extra: 'ignored' },
      { title: 'two', callbackData: 'cb2' },
    ];
    expect(storedButtonsSchema.parse(value)).toEqual([
      { title: 'one', callbackData: 'cb1' },
      { title: 'two', callbackData: 'cb2' },
    ]);
    expect(
      storedButtonsSchema.parse([{ title: '  yes  ', callbackData: '  y  ' }]),
    ).toEqual([{ title: '  yes  ', callbackData: '  y  ' }]);
  });
});
