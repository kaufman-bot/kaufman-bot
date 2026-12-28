import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getTelegramReceiveMode,
  TELEGRAM_RECEIVE_MODE_ENV,
} from './telegram-receive-mode.js';

describe('getTelegramReceiveMode', () => {
  const originalMode = process.env[TELEGRAM_RECEIVE_MODE_ENV];

  beforeEach(() => {
    delete process.env[TELEGRAM_RECEIVE_MODE_ENV];
  });

  afterEach(() => {
    if (originalMode === undefined) {
      delete process.env[TELEGRAM_RECEIVE_MODE_ENV];
    } else {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = originalMode;
    }
  });

  it('defaults to webhook when unset or blank', () => {
    expect(getTelegramReceiveMode()).toBe('webhook');
    process.env[TELEGRAM_RECEIVE_MODE_ENV] = '   ';
    expect(getTelegramReceiveMode()).toBe('webhook');
  });

  it('accepts explicit webhook mode', () => {
    process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'webhook';
    expect(getTelegramReceiveMode()).toBe('webhook');
  });

  it('accepts polling mode, case-insensitively and trimmed', () => {
    process.env[TELEGRAM_RECEIVE_MODE_ENV] = '  POLLING  ';
    expect(getTelegramReceiveMode()).toBe('polling');
  });

  it('accepts long-polling aliases', () => {
    process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'long-polling';
    expect(getTelegramReceiveMode()).toBe('polling');
    process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'long_polling';
    expect(getTelegramReceiveMode()).toBe('polling');
  });

  it('warns and falls back to webhook on an unknown value', () => {
    const warnSpy = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    try {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'telepathy';
      expect(getTelegramReceiveMode()).toBe('webhook');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          'Unsupported TELEGRAM_RECEIVE_MODE="telepathy"',
        ),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });
});
