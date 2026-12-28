import { Logger } from '@nestjs/common';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createTelegramBot,
  TELEGRAM_PROXY_URL_ENV,
} from './telegram-bot.factory.js';

interface BotWithClientConfig {
  clientConfig?: {
    baseFetchConfig?: { agent?: unknown };
  };
}

function getProxyAgent(token = '123456:TEST-token'): unknown {
  const bot = createTelegramBot(token) as unknown as BotWithClientConfig;
  return bot.clientConfig?.baseFetchConfig?.agent;
}

describe('createTelegramBot', () => {
  const originalProxyUrl = process.env[TELEGRAM_PROXY_URL_ENV];

  beforeEach(() => {
    delete process.env[TELEGRAM_PROXY_URL_ENV];
  });

  afterEach(() => {
    if (originalProxyUrl === undefined) {
      delete process.env[TELEGRAM_PROXY_URL_ENV];
    } else {
      process.env[TELEGRAM_PROXY_URL_ENV] = originalProxyUrl;
    }
  });

  it('creates a direct bot when TELEGRAM_PROXY_URL is unset', () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    try {
      expect(getProxyAgent()).toBeUndefined();
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Telegram proxy disabled'),
      );
    } finally {
      logSpy.mockRestore();
    }
  });

  it('creates a direct bot when TELEGRAM_PROXY_URL is blank', () => {
    process.env[TELEGRAM_PROXY_URL_ENV] = '   ';
    expect(getProxyAgent()).toBeUndefined();
  });

  it('uses HttpsProxyAgent for an http(s) proxy URL', () => {
    process.env[TELEGRAM_PROXY_URL_ENV] = 'http://user:pass@proxy.example:8080';
    const logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    try {
      expect(getProxyAgent()).toBeInstanceOf(HttpsProxyAgent);
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          'Telegram proxy enabled for bot: HTTP CONNECT proxy (with auth)',
        ),
      );
      const logged = logSpy.mock.calls.flat().join('\n');
      expect(logged).not.toContain('user:pass');
      expect(logged).not.toContain('proxy.example');
      expect(logged).not.toContain('8080');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('uses SocksProxyAgent for a socks5 proxy URL', () => {
    process.env[TELEGRAM_PROXY_URL_ENV] = 'socks5://proxy.example:1080';
    expect(getProxyAgent()).toBeInstanceOf(SocksProxyAgent);
  });

  it('treats socks:// as a SOCKS proxy too', () => {
    process.env[TELEGRAM_PROXY_URL_ENV] = 'socks://proxy.example:1080';
    expect(getProxyAgent()).toBeInstanceOf(SocksProxyAgent);
  });

  it('rejects a malformed URL without leaking it', () => {
    process.env[TELEGRAM_PROXY_URL_ENV] = 'http://user:super-secret@';
    expect(() => createTelegramBot('123:TEST')).toThrow(
      `${TELEGRAM_PROXY_URL_ENV} must be a valid proxy URL`,
    );
    try {
      createTelegramBot('123:TEST');
    } catch (err) {
      expect(String(err)).not.toContain('super-secret');
    }
  });

  it('rejects an unsupported proxy protocol', () => {
    process.env[TELEGRAM_PROXY_URL_ENV] = 'ftp://proxy.example:21';
    expect(() => createTelegramBot('123:TEST')).toThrow(
      /unsupported protocol "ftp:"/,
    );
  });
});
