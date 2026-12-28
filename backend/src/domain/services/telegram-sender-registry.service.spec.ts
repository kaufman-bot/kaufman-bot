import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TelegramSender } from '../../interfaces/telegram-sender.interface.js';
import { TelegramSenderRegistry } from './telegram-sender-registry.service.js';

const makeSender = (): TelegramSender => ({
  sendMessage: vi.fn().mockResolvedValue(1),
  editMessageText: vi.fn().mockResolvedValue(undefined),
  answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
});

describe('TelegramSenderRegistry', () => {
  let registry: TelegramSenderRegistry;
  let createSenderSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    registry = new TelegramSenderRegistry();
    createSenderSpy = vi
      .spyOn(registry as any, 'createSender')
      .mockImplementation(() => makeSender());
  });

  it('caches a sender per bot while the token is unchanged', () => {
    const first = registry.getOrCreateSender('bot-1', 'token-1');
    const second = registry.getOrCreateSender('bot-1', 'token-1');

    expect(second).toBe(first);
    expect(createSenderSpy).toHaveBeenCalledTimes(1);
  });

  it('recreates the sender when the bot token changes', () => {
    const first = registry.getOrCreateSender('bot-1', 'token-1');
    const second = registry.getOrCreateSender('bot-1', 'token-2');

    expect(second).not.toBe(first);
    expect(createSenderSpy).toHaveBeenCalledTimes(2);
    expect(createSenderSpy).toHaveBeenNthCalledWith(2, 'token-2');
  });

  it('invalidates a cached sender', () => {
    const first = registry.getOrCreateSender('bot-1', 'token-1');
    registry.invalidateSender('bot-1');
    const second = registry.getOrCreateSender('bot-1', 'token-1');

    expect(second).not.toBe(first);
    expect(createSenderSpy).toHaveBeenCalledTimes(2);
  });
});
