import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { TelegramBridgeService } from './telegram-bridge.service.js';
import {
  TELEGRAM_POLLING_ALLOWED_UPDATES,
  TELEGRAM_POLLING_TIMEOUT_SECONDS,
  TelegramPollingService,
} from './telegram-polling.service.js';
import { TELEGRAM_RECEIVE_MODE_ENV } from './telegram-receive-mode.js';

const makePrismaMock = () => ({
  telegramBot: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
});

function createFakeBot() {
  return {
    api: {
      deleteWebhook: vi.fn().mockResolvedValue(true),
      getUpdates: vi.fn(),
    },
  };
}

/**
 * Returns a getUpdates promise that stays pending until the polling loop's
 * AbortSignal fires, so the test can stop the loop cleanly.
 */
function pendingUntilAborted(signal?: AbortSignal): Promise<never> {
  return new Promise<never>((_, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }
    signal?.addEventListener('abort', () => reject(new Error('aborted')), {
      once: true,
    });
  });
}

describe('TelegramPollingService', () => {
  const originalMode = process.env[TELEGRAM_RECEIVE_MODE_ENV];
  let prisma: ReturnType<typeof makePrismaMock>;
  let bridge: { handleUpdate: Mock };
  let service: TelegramPollingService;
  let createBotSpy: Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env[TELEGRAM_RECEIVE_MODE_ENV];
    prisma = makePrismaMock();
    bridge = { handleUpdate: vi.fn().mockResolvedValue(true) };
    service = new TelegramPollingService(
      prisma as unknown as PrismaService,
      bridge as unknown as TelegramBridgeService,
    );
    createBotSpy = vi
      .spyOn(service as any, 'createBot')
      .mockImplementation(() => createFakeBot() as any);
  });

  afterEach(() => {
    service.onModuleDestroy();
    if (originalMode === undefined) {
      delete process.env[TELEGRAM_RECEIVE_MODE_ENV];
    } else {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = originalMode;
    }
  });

  describe('onApplicationBootstrap', () => {
    it('does nothing in webhook mode', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'webhook';

      await service.onApplicationBootstrap();

      expect(prisma.telegramBot.findMany).not.toHaveBeenCalled();
      expect(createBotSpy).not.toHaveBeenCalled();
    });

    it('starts long polling for active bots in polling mode and dispatches updates', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
      const fakeBot = createFakeBot();
      const updates = [
        { update_id: 10, message: { text: '/start abc', chat: { id: 5 } } },
        {
          update_id: 11,
          callback_query: { id: 'cq-1', data: 'ping', from: { id: 5 } },
        },
      ];
      let call = 0;
      fakeBot.api.getUpdates.mockImplementation(
        (params: unknown, signal?: AbortSignal) => {
          call += 1;
          if (call === 1) {
            return Promise.resolve(updates);
          }
          return pendingUntilAborted(signal);
        },
      );
      createBotSpy.mockReturnValue(fakeBot);
      prisma.telegramBot.findMany.mockResolvedValue([
        { id: 'bot-1', botToken: 'token-1', webhookSecret: 'secret-1' },
      ]);

      await service.onApplicationBootstrap();

      expect(prisma.telegramBot.findMany).toHaveBeenCalledWith({
        where: { isActive: true },
        select: { id: true, botToken: true, webhookSecret: true },
      });
      expect(createBotSpy).toHaveBeenCalledWith(
        'token-1',
        'long polling (bot-1)',
      );

      await vi.waitFor(() => {
        expect(bridge.handleUpdate).toHaveBeenCalledTimes(2);
      });
      expect(fakeBot.api.deleteWebhook).toHaveBeenCalled();
      expect(bridge.handleUpdate).toHaveBeenNthCalledWith(
        1,
        'bot-1',
        updates[0],
        'secret-1',
      );
      expect(bridge.handleUpdate).toHaveBeenNthCalledWith(
        2,
        'bot-1',
        updates[1],
        'secret-1',
      );
      expect(fakeBot.api.getUpdates).toHaveBeenNthCalledWith(
        1,
        {
          timeout: TELEGRAM_POLLING_TIMEOUT_SECONDS,
          allowed_updates: TELEGRAM_POLLING_ALLOWED_UPDATES,
        },
        expect.anything(),
      );
      await vi.waitFor(() => {
        expect(fakeBot.api.getUpdates).toHaveBeenCalledTimes(2);
      });
      expect(fakeBot.api.getUpdates).toHaveBeenNthCalledWith(
        2,
        {
          offset: 12,
          timeout: TELEGRAM_POLLING_TIMEOUT_SECONDS,
          allowed_updates: TELEGRAM_POLLING_ALLOWED_UPDATES,
        },
        expect.anything(),
      );
    });

    it('continues polling when deleteWebhook fails', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
      const fakeBot = createFakeBot();
      fakeBot.api.deleteWebhook.mockRejectedValueOnce(new Error('timeout'));
      fakeBot.api.getUpdates.mockImplementation(
        (_params: unknown, signal?: AbortSignal) => pendingUntilAborted(signal),
      );
      createBotSpy.mockReturnValue(fakeBot);
      prisma.telegramBot.findMany.mockResolvedValue([
        { id: 'bot-1', botToken: 'token-1', webhookSecret: 'secret-1' },
      ]);

      await service.onApplicationBootstrap();

      await vi.waitFor(() => {
        expect(fakeBot.api.getUpdates).toHaveBeenCalled();
      });
    });
  });

  describe('syncById', () => {
    it('starts polling for an active bot and stops it when disabled', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
      const fakeBot = createFakeBot();
      fakeBot.api.getUpdates.mockImplementation(
        (_params: unknown, signal?: AbortSignal) => pendingUntilAborted(signal),
      );
      createBotSpy.mockReturnValue(fakeBot);
      prisma.telegramBot.findUnique.mockResolvedValue({
        botToken: 'token-1',
        webhookSecret: 'secret-1',
        isActive: true,
      });

      await service.syncById('bot-1');

      await vi.waitFor(() => {
        expect(fakeBot.api.getUpdates).toHaveBeenCalled();
      });
      const signal = fakeBot.api.getUpdates.mock.calls[0][1] as AbortSignal;
      expect(signal.aborted).toBe(false);

      prisma.telegramBot.findUnique.mockResolvedValue({
        botToken: 'token-1',
        webhookSecret: 'secret-1',
        isActive: false,
      });
      await service.syncById('bot-1');

      expect(signal.aborted).toBe(true);
      expect(fakeBot.api.deleteWebhook).toHaveBeenCalledTimes(2);
    });

    it('does not restart a running loop when the token is unchanged', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
      const fakeBot = createFakeBot();
      fakeBot.api.getUpdates.mockImplementation(
        (_params: unknown, signal?: AbortSignal) => pendingUntilAborted(signal),
      );
      createBotSpy.mockReturnValue(fakeBot);
      prisma.telegramBot.findUnique.mockResolvedValue({
        botToken: 'token-1',
        webhookSecret: 'secret-1',
        isActive: true,
      });

      await service.syncById('bot-1');
      await service.syncById('bot-1');

      await vi.waitFor(() => {
        expect(fakeBot.api.getUpdates).toHaveBeenCalledTimes(1);
      });
      expect(createBotSpy).toHaveBeenCalledTimes(1);
      const signal = fakeBot.api.getUpdates.mock.calls[0][1] as AbortSignal;
      expect(signal.aborted).toBe(false);
    });

    it('restarts polling when the token changes', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
      const firstBot = createFakeBot();
      const secondBot = createFakeBot();
      firstBot.api.getUpdates.mockImplementation(
        (_params: unknown, signal?: AbortSignal) => pendingUntilAborted(signal),
      );
      secondBot.api.getUpdates.mockImplementation(
        (_params: unknown, signal?: AbortSignal) => pendingUntilAborted(signal),
      );
      createBotSpy.mockReturnValueOnce(firstBot).mockReturnValueOnce(secondBot);

      prisma.telegramBot.findUnique.mockResolvedValue({
        botToken: 'token-1',
        webhookSecret: 'secret-1',
        isActive: true,
      });
      await service.syncById('bot-1');
      await vi.waitFor(() => {
        expect(firstBot.api.getUpdates).toHaveBeenCalledTimes(1);
      });
      const firstSignal = firstBot.api.getUpdates.mock
        .calls[0][1] as AbortSignal;

      prisma.telegramBot.findUnique.mockResolvedValue({
        botToken: 'token-2',
        webhookSecret: 'secret-1',
        isActive: true,
      });
      await service.syncById('bot-1');

      expect(firstSignal.aborted).toBe(true);
      await vi.waitFor(() => {
        expect(secondBot.api.getUpdates).toHaveBeenCalledTimes(1);
      });
      expect(createBotSpy).toHaveBeenLastCalledWith(
        'token-2',
        'long polling (bot-1)',
      );
    });

    it('stops polling and removes the webhook when the bot is deleted', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
      const fakeBot = createFakeBot();
      fakeBot.api.getUpdates.mockImplementation(
        (_params: unknown, signal?: AbortSignal) => pendingUntilAborted(signal),
      );
      createBotSpy.mockReturnValue(fakeBot);
      prisma.telegramBot.findUnique.mockResolvedValue({
        botToken: 'token-1',
        webhookSecret: 'secret-1',
        isActive: true,
      });
      await service.syncById('bot-1');
      await vi.waitFor(() => {
        expect(fakeBot.api.getUpdates).toHaveBeenCalledTimes(1);
      });
      const signal = fakeBot.api.getUpdates.mock.calls[0][1] as AbortSignal;

      prisma.telegramBot.findUnique.mockResolvedValue(null);
      await service.syncById('bot-1');

      expect(signal.aborted).toBe(true);
    });
  });

  describe('unregisterByToken', () => {
    it('stops a matching polling loop and removes the webhook', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
      const fakeBot = createFakeBot();
      fakeBot.api.getUpdates.mockImplementation(
        (_params: unknown, signal?: AbortSignal) => pendingUntilAborted(signal),
      );
      createBotSpy.mockReturnValue(fakeBot);
      prisma.telegramBot.findMany.mockResolvedValue([
        { id: 'bot-1', botToken: 'token-1', webhookSecret: 'secret-1' },
      ]);
      await service.onApplicationBootstrap();
      await vi.waitFor(() => {
        expect(fakeBot.api.getUpdates).toHaveBeenCalledTimes(1);
      });
      const signal = fakeBot.api.getUpdates.mock.calls[0][1] as AbortSignal;
      // The initial deleteWebhook before polling + the unregister delete.
      expect(fakeBot.api.deleteWebhook).toHaveBeenCalledTimes(1);

      await service.unregisterByToken('token-1');

      expect(signal.aborted).toBe(true);
      expect(fakeBot.api.deleteWebhook).toHaveBeenCalledTimes(2);
    });
  });

  describe('onModuleDestroy', () => {
    it('aborts all running polling loops', async () => {
      process.env[TELEGRAM_RECEIVE_MODE_ENV] = 'polling';
      const fakeBot = createFakeBot();
      fakeBot.api.getUpdates.mockImplementation(
        (_params: unknown, signal?: AbortSignal) => pendingUntilAborted(signal),
      );
      createBotSpy.mockReturnValue(fakeBot);
      prisma.telegramBot.findMany.mockResolvedValue([
        { id: 'bot-1', botToken: 'token-1', webhookSecret: 'secret-1' },
      ]);
      await service.onApplicationBootstrap();
      await vi.waitFor(() => {
        expect(fakeBot.api.getUpdates).toHaveBeenCalledTimes(1);
      });
      const signal = fakeBot.api.getUpdates.mock.calls[0][1] as AbortSignal;

      service.onModuleDestroy();

      expect(signal.aborted).toBe(true);
    });
  });
});
