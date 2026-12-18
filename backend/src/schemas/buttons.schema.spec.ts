import { describe, expect, it } from 'vitest';
import {
  MAX_BUTTONS,
  MAX_TITLE_LENGTH,
} from '../constants/buttons.constants.js';
import { MAX_CALLBACK_LENGTH } from '../constants/chat.constants.js';
import { ValidationError } from '../errors/app-error.js';
import { ERROR_CODES } from '../errors/error-codes.js';
import { ERROR_MESSAGES } from '../errors/error-messages.js';
import { parseOrThrow } from '../errors/zod-parse.js';
import { buttonsErrorCode, buttonsSchema } from './buttons.schema.js';

const mkButton = (
  title = 'Да',
  callbackData = 'confirm',
): { title: string; callbackData: string } => ({ title, callbackData });

/** Parses through the service entry point and returns the domain error. */
const parseError = (value: unknown): ValidationError => {
  try {
    parseOrThrow(buttonsSchema, value, buttonsErrorCode);
  } catch (error) {
    return error as ValidationError;
  }
  throw new Error('expected buttonsSchema to reject the value');
};

describe('buttonsSchema (write path)', () => {
  it('accepts undefined / null / [] as "no buttons supplied" (null output)', () => {
    expect(buttonsSchema.parse(undefined)).toBeNull();
    expect(buttonsSchema.parse(null)).toBeNull();
    expect(buttonsSchema.parse([])).toBeNull();
  });

  it('accepts a well-formed set within the limit, trimming and dropping extra fields', () => {
    const buttons = Array.from({ length: MAX_BUTTONS }, (_, i) => ({
      title: `  b${i}  `,
      callbackData: `cb${i}`,
      extra: 'ignored',
    }));
    expect(buttonsSchema.parse(buttons)).toEqual(
      Array.from({ length: MAX_BUTTONS }, (_, i) => ({
        title: `b${i}`,
        callbackData: `cb${i}`,
      })),
    );
  });

  it('rejects a non-array value with BUTTONS_NOT_ARRAY', () => {
    const caught = parseError('nope');
    expect(caught).toBeInstanceOf(ValidationError);
    expect(caught.code).toBe(ERROR_CODES.BUTTONS_NOT_ARRAY);
    expect(caught.message).toBe(ERROR_MESSAGES.BUTTONS_NOT_ARRAY);
  });

  it(`rejects when the array exceeds MAX_BUTTONS (${MAX_BUTTONS}) with BUTTONS_TOO_MANY`, () => {
    const tooMany = Array.from({ length: MAX_BUTTONS + 1 }, () => mkButton());
    const caught = parseError(tooMany);
    expect(caught.code).toBe(ERROR_CODES.BUTTONS_TOO_MANY);
    expect(caught.message).toBe(ERROR_MESSAGES.BUTTONS_TOO_MANY(MAX_BUTTONS));
  });

  it('rejects a non-object entry with BUTTON_ITEM_SHAPE at its index', () => {
    const caught = parseError([mkButton(), 'oops']);
    expect(caught.code).toBe(ERROR_CODES.BUTTON_ITEM_SHAPE);
    expect(caught.message).toBe(ERROR_MESSAGES.BUTTON_ITEM_SHAPE(1));
  });

  it('rejects an empty or whitespace-only title with BUTTON_TITLE_EMPTY', () => {
    for (const title of ['', '   ']) {
      const caught = parseError([mkButton(title, 'cb')]);
      expect(caught.code).toBe(ERROR_CODES.BUTTON_TITLE_EMPTY);
      expect(caught.message).toBe(ERROR_MESSAGES.BUTTON_TITLE_EMPTY(0));
    }
  });

  it('rejects a wrong-type title with BUTTON_TITLE_EMPTY', () => {
    const caught = parseError([{ title: 42, callbackData: 'cb' }]);
    expect(caught.code).toBe(ERROR_CODES.BUTTON_TITLE_EMPTY);
    expect(caught.message).toBe(ERROR_MESSAGES.BUTTON_TITLE_EMPTY(0));
  });

  it(`rejects a title longer than MAX_TITLE_LENGTH (${MAX_TITLE_LENGTH}) with BUTTON_TITLE_TOO_LONG`, () => {
    const caught = parseError([
      mkButton('a'.repeat(MAX_TITLE_LENGTH + 1), 'cb'),
    ]);
    expect(caught.code).toBe(ERROR_CODES.BUTTON_TITLE_TOO_LONG);
    expect(caught.message).toBe(
      ERROR_MESSAGES.BUTTON_TITLE_TOO_LONG(0, MAX_TITLE_LENGTH),
    );
  });

  it('rejects an empty or whitespace-only callbackData with BUTTON_CALLBACK_EMPTY', () => {
    for (const callbackData of ['', '   ']) {
      const caught = parseError([mkButton('ok', callbackData)]);
      expect(caught.code).toBe(ERROR_CODES.BUTTON_CALLBACK_EMPTY);
      expect(caught.message).toBe(ERROR_MESSAGES.BUTTON_CALLBACK_EMPTY(0));
    }
  });

  it(`rejects a callbackData longer than MAX_CALLBACK_LENGTH (${MAX_CALLBACK_LENGTH}) with BUTTON_CALLBACK_TOO_LONG`, () => {
    const caught = parseError([
      mkButton('ok', 'b'.repeat(MAX_CALLBACK_LENGTH + 1)),
    ]);
    expect(caught.code).toBe(ERROR_CODES.BUTTON_CALLBACK_TOO_LONG);
    expect(caught.message).toBe(
      ERROR_MESSAGES.BUTTON_CALLBACK_TOO_LONG(0, MAX_CALLBACK_LENGTH),
    );
  });

  it('reports only the first violation across entries and fields', () => {
    const caught = parseError([mkButton('', 'cb'), mkButton('ok', '')]);
    expect(caught.message).toBe(ERROR_MESSAGES.BUTTON_TITLE_EMPTY(0));
  });
});
