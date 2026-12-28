import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TELEGRAM_RECEIVE_MODE_ENV } from './telegram-receive-mode.js';
import { TelegramWebhookService } from './telegram-webhook.service.js';

const makePrismaMock = () => {
  const findMany = vi.fn();
  const findUnique = vi.fn();

  return {
    instance: {
      telegramBot: { findMany, findUnique },
    } as any,
    findMany,
    findUnique,
  };
};

/**
 * Creates a fake grammy Bot object with mocked api methods.
 * We replace `createBot` (the factory method) on the service instance.
 */
function createFakeBot() {
  return {
    api: {
      setWebhook: vi.fn().mockResolvedValue(true),
      deleteWebhook: vi.fn().mockResolvedValue(true),
    },
  };
}

describe('TelegramWebhookService', () => {
  const originalMode = process.env[TELEGRAM_RECEIVE_MODE_ENV];
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: TelegramWebhookService;
  let fakeBot: ReturnType<typeof createFakeBot>;
  let devTunnel: { getBaseUrl: ReturnType<typeof vi.fn> };
  let polling: {
    syncById: ReturnType<typeof vi.fn>;
    unregisterByToken: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env[TELEGRAM_RECEIVE_MODE_ENV];
    prisma = makePrismaMock();
    devTunnel = {
      getBaseUrl: vi.fn().mockResolvedValue('https://example.com'),
    };
    polling = {
      syncById: vi.fn().mockResolvedValue(undefined),
      unregisterByToken: vi.fn().mockResolvedValue(undefined),
    };
    service = new TelegramWebhookService(
      prisma.instance,
      devTunnel as any,
      polling as any,
    );
    fakeBot = createFakeBot();
    vi.spyOn(
      service as unknown as { createBot: (token: string) => unknown },
      'createBot',
    ).mockReturnValue(fakeBot);
  });

  afterEach(() => {
    if (originalMode === undefined) {
      delete process.env[TELEGRAM_RECEIVE_MODE_ENV];
    } else {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = originalMode;
    }
  });

  describe('onApplicationBootstrap', () => {
    it('skips when base URL is not available', async () => {
      devTunnel.getBaseUrl.mockResolvedValueOnce(null);

      await service.onApplicationBootstrap();

      expect(prisma.findMany).not.toHaveBeenCalled();
    });

    it('queries active bots and attempts setWebhook for each', async () => {
      prisma.findMany.mockResolvedValue([
        { id: 'bot-1', botToken: 'token-1', webhookSecret: 'secret-1' },
      ]);
      prisma.findUnique.mockResolvedValue({
        botToken: 'token-1',
        webhookSecret: 'secret-1',
        isActive: true,
      });

      await service.onApplicationBootstrap();

      // Once for the bootstrap resolve, once more inside the fire-and-forget
      // syncById that bootstrap kicks off for the bot.
      expect(devTunnel.getBaseUrl).toHaveBeenCalledTimes(2);
      expect(prisma.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        select: { id: true, botToken: true, webhookSecret: true },
      });
      await vi.waitFor(() => {
        expect(fakeBot.api.setWebhook).toHaveBeenCalled();
      });
    });
  });

  describe('syncById', () => {
    it('calls setWebhook when bot is active', async () => {
      prisma.findUnique.mockResolvedValue({
        botToken: 'token-abc',
        webhookSecret: 'secret-xyz',
        isActive: true,
      });

      await service.syncById('bot-1');

      expect(devTunnel.getBaseUrl).toHaveBeenCalled();
      expect(prisma.findUnique).toHaveBeenCalledWith({
        where: { id: 'bot-1' },
        select: { botToken: true, webhookSecret: true, isActive: true },
      });
      expect(fakeBot.api.setWebhook).toHaveBeenCalledWith(
        'https://example.com/api/telegram/webhook/bot-1',
        { secret_token: 'secret-xyz' },
      );
    });

    it('calls deleteWebhook when bot is inactive', async () => {
      prisma.findUnique.mockResolvedValue({
        botToken: 'token-abc',
        webhookSecret: 'secret-xyz',
        isActive: false,
      });

      await service.syncById('bot-1');

      expect(fakeBot.api.deleteWebhook).toHaveBeenCalled();
      expect(fakeBot.api.setWebhook).not.toHaveBeenCalled();
    });

    it('skips silently when bot not found', async () => {
      prisma.findUnique.mockResolvedValue(null);

      await service.syncById('bot-nonexistent');

      expect(fakeBot.api.setWebhook).not.toHaveBeenCalled();
      expect(fakeBot.api.deleteWebhook).not.toHaveBeenCalled();
    });

    it('swallows Telegram API errors (best-effort)', async () => {
      prisma.findUnique.mockResolvedValue({
        botToken: 'token-abc',
        webhookSecret: 'secret-xyz',
        isActive: true,
      });
      fakeBot.api.setWebhook.mockRejectedValueOnce(
        new Error('Network timeout'),
      );

      await expect(service.syncById('bot-1')).resolves.toBeUndefined();
    });

    it('skips when base URL is not available', async () => {
      devTunnel.getBaseUrl.mockResolvedValueOnce(null);

      await service.syncById('bot-1');

      expect(prisma.findUnique).not.toHaveBeenCalled();
      expect(fakeBot.api.setWebhook).not.toHaveBeenCalled();
      expect(fakeBot.api.deleteWebhook).not.toHaveBeenCalled();
    });
  });

  describe('polling mode', () => {
    beforeEach(() => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
    });

    it('skips webhook registration on bootstrap and does not resolve the tunnel', async () => {
      await service.onApplicationBootstrap();

      expect(devTunnel.getBaseUrl).not.toHaveBeenCalled();
      expect(prisma.findMany).not.toHaveBeenCalled();
      expect(fakeBot.api.setWebhook).not.toHaveBeenCalled();
    });

    it('delegates syncById to the polling service', async () => {
      await service.syncById('bot-1');

      expect(polling.syncById).toHaveBeenCalledWith('bot-1');
      expect(devTunnel.getBaseUrl).not.toHaveBeenCalled();
      expect(prisma.findUnique).not.toHaveBeenCalled();
      expect(fakeBot.api.setWebhook).not.toHaveBeenCalled();
    });

    it('delegates unregisterByToken to the polling service', async () => {
      await service.unregisterByToken('some-token');

      expect(polling.unregisterByToken).toHaveBeenCalledWith('some-token');
      expect(devTunnel.getBaseUrl).not.toHaveBeenCalled();
      expect(fakeBot.api.deleteWebhook).not.toHaveBeenCalled();
    });
  });

  describe('unregisterByToken', () => {
    it('calls deleteWebhook with the given token', async () => {
      await service.unregisterByToken('some-token');

      expect(devTunnel.getBaseUrl).toHaveBeenCalled();
      expect(fakeBot.api.deleteWebhook).toHaveBeenCalled();
    });

    it('swallows errors (best-effort)', async () => {
      fakeBot.api.deleteWebhook.mockRejectedValueOnce(
        new Error('401 Unauthorized'),
      );

      await expect(
        service.unregisterByToken('bad-token'),
      ).resolves.toBeUndefined();
    });

    it('skips when base URL is not available', async () => {
      devTunnel.getBaseUrl.mockResolvedValueOnce(null);

      await service.unregisterByToken('some-token');

      expect(fakeBot.api.deleteWebhook).not.toHaveBeenCalled();
    });
  });
});
