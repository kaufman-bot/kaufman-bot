import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../../../generated/prisma/client.js';
import { TimePlugin } from './time.plugin.js';

describe('TimePlugin', () => {
  const plugin = new TimePlugin();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T09:30:45Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('matches only the exact "/time" and legacy "time" commands', () => {
    expect(plugin.canHandle('/time')).toBe(true);
    expect(plugin.canHandle('time')).toBe(true);
    expect(plugin.canHandle('  /TIME ')).toBe(true);
    expect(plugin.canHandle('  TIME ')).toBe(true);
    expect(plugin.canHandle('what time is it')).toBe(false);
    expect(plugin.canHandle('тайм')).toBe(false);
    expect(plugin.canHandle('time?')).toBe(false);
    expect(plugin.canHandle('/time?')).toBe(false);
    expect(plugin.canHandle('/timezone')).toBe(false);
    expect(plugin.canHandle('/start')).toBe(false);
  });

  it('replies with the server time in the user time zone', async () => {
    const reply = await plugin.handle({
      user: { timezone: 'Europe/Moscow' } as User,
      content: 'time',
      kind: 'TEXT' as const,
    });
    expect(reply).toBe('2026-11-01 12:30:45 (Europe/Moscow)');
  });

  it('falls back to UTC when the user has no time zone', async () => {
    const reply = await plugin.handle({
      user: { timezone: null } as User,
      content: 'time',
      kind: 'TEXT' as const,
    });
    expect(reply).toBe('2026-11-01 09:30:45 (UTC)');
  });

  it('declares a localized main-menu item that opens the time reply', async () => {
    expect(plugin.menu.title).toEqual({ en: 'Time', ru: 'Время' });
    expect(plugin.menu.title.en).toBeTruthy();
    expect(plugin.menu.title.ru).toBeTruthy();
    const reply = await plugin.menu.open({
      user: { timezone: 'Europe/Moscow' } as User,
    });
    expect(reply).toBe('2026-11-01 12:30:45 (Europe/Moscow)');
  });
});
