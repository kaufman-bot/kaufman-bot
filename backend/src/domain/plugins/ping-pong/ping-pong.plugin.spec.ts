import { describe, expect, it } from 'vitest';
import type { User } from '../../../generated/prisma/client.js';
import { PingPongPlugin } from './ping-pong.plugin.js';

describe('PingPongPlugin', () => {
  const plugin = new PingPongPlugin();

  it('matches "/ping" and legacy "ping" case-insensitively with spaces', () => {
    expect(plugin.canHandle('/ping')).toBe(true);
    expect(plugin.canHandle('ping')).toBe(true);
    expect(plugin.canHandle('PING')).toBe(true);
    expect(plugin.canHandle('  /PING  ')).toBe(true);
    expect(plugin.canHandle('  Ping  ')).toBe(true);
  });

  it('does not match other messages or slash commands', () => {
    expect(plugin.canHandle('ping pong')).toBe(false);
    expect(plugin.canHandle('пинг')).toBe(false);
    expect(plugin.canHandle('ping!')).toBe(false);
    expect(plugin.canHandle('/ping!')).toBe(false);
    expect(plugin.canHandle('/ping pong')).toBe(false);
    expect(plugin.canHandle('/pingpong')).toBe(false);
    expect(plugin.canHandle('/start')).toBe(false);
    expect(plugin.canHandle('')).toBe(false);
  });

  it('replies with "pong"', async () => {
    const reply = await plugin.handle({
      user: { id: 'user-1' } as User,
      content: 'ping',
      kind: 'TEXT' as const,
    });
    expect(reply).toBe('pong');
  });

  it('declares a localized main-menu item that opens the plugin reply', async () => {
    expect(plugin.menu.title).toEqual({ en: 'Ping-Pong', ru: 'Пинг-понг' });
    expect(plugin.menu.title.en).toBeTruthy();
    expect(plugin.menu.title.ru).toBeTruthy();
    const reply = await plugin.menu.open({
      user: { id: 'user-1' } as User,
    });
    expect(reply).toBe('pong');
  });
});
