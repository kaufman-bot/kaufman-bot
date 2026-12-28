import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiKeysService } from '../../crud/services/api-keys.service.js';
import { AppError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { createHashFromString } from '../../utils/createHashFromString.js';
import { TelegramLoginService } from './telegram-login.service.js';

const expectDomainError = async (
  promise: Promise<unknown>,
  code: string,
  message: string,
): Promise<AppError> => {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect((caught as AppError).code).toBe(code);
  expect((caught as AppError).message).toBe(message);
  return caught as AppError;
};

const makePrismaMock = () => {
  const telegramBotFindFirst = vi.fn();
  const sessionCreate = vi.fn();
  const sessionFindUnique = vi.fn();
  const sessionUpdateMany = vi.fn();
  const sessionUpdate = vi.fn();
  const identityFindUnique = vi.fn();
  const identityCreate = vi.fn();
  const userCreate = vi.fn();
  const userUpdate = vi.fn();
  const apiKeyCreate = vi.fn();
  const apiKeyFindUnique = vi.fn();
  const transaction = vi.fn();

  const instance: any = {
    telegramBot: { findFirst: telegramBotFindFirst },
    telegramLoginSession: {
      create: sessionCreate,
      findUnique: sessionFindUnique,
      updateMany: sessionUpdateMany,
      update: sessionUpdate,
    },
    telegramAuthIdentity: {
      findUnique: identityFindUnique,
      create: identityCreate,
    },
    user: { create: userCreate, update: userUpdate },
    apiKey: { create: apiKeyCreate, findUnique: apiKeyFindUnique },
    $transaction: transaction,
  };
  transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
    callback(instance),
  );

  return {
    instance,
    telegramBotFindFirst,
    sessionCreate,
    sessionFindUnique,
    sessionUpdateMany,
    sessionUpdate,
    identityFindUnique,
    identityCreate,
    userCreate,
    userUpdate,
    apiKeyCreate,
    apiKeyFindUnique,
    transaction,
  };
};

const activeBot = {
  id: 'bot-1',
  name: 'Auth Bot',
  botUsername: 'auth_bot',
};

function sessionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'session-1',
    hash: createHashFromString('raw-hash'),
    botId: 'bot-1',
    status: 'PENDING',
    expiresAt: new Date(Date.now() + 60_000),
    userId: null,
    apiKeyId: null,
    confirmedAt: null,
    consumedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

function apiKeyRow(id = 'key-1') {
  return {
    id,
    key: `sk-${id}`,
    name: 'Telegram login',
    isActive: true,
    expiresAt: null,
    userId: 'user-1',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('TelegramLoginService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: TelegramLoginService;

  beforeEach(() => {
    prisma = makePrismaMock();
    service = new TelegramLoginService(
      prisma.instance,
      new ApiKeysService(prisma.instance),
    );
  });

  describe('getConfig', () => {
    it('returns enabled with the active login bot data', async () => {
      prisma.telegramBotFindFirst.mockResolvedValue(activeBot);

      const config = await service.getConfig();

      expect(config.enabled).toBe(true);
      expect(config.botName).toBe('Auth Bot');
      expect(config.botUsername).toBe('auth_bot');
      expect(prisma.telegramBotFindFirst).toHaveBeenCalledWith({
        where: {
          isLoginActive: true,
          isActive: true,
          pluginType: { in: ['AUTH', 'MIXED'] },
          botUsername: { not: null },
        },
        select: { id: true, name: true, botUsername: true },
      });
    });

    it('returns disabled when no active login bot exists', async () => {
      prisma.telegramBotFindFirst.mockResolvedValue(null);

      const config = await service.getConfig();

      expect(config.enabled).toBe(false);
      expect(config.botName).toBeNull();
      expect(config.botUsername).toBeNull();
    });
  });

  describe('createSession', () => {
    it('stores only the SHA-256 digest and returns the raw hash and deep-link', async () => {
      prisma.telegramBotFindFirst.mockResolvedValue(activeBot);
      prisma.sessionCreate.mockResolvedValue(sessionRow());

      const created = await service.createSession();

      expect(created.hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(created.url).toBe(`https://t.me/auth_bot?start=${created.hash}`);
      expect(created.botUsername).toBe('auth_bot');
      const expiresAt = new Date(created.expiresAt).getTime();
      expect(expiresAt).toBeGreaterThan(Date.now() + 9 * 60_000);
      expect(expiresAt).toBeLessThanOrEqual(Date.now() + 10 * 60_000 + 1000);

      expect(prisma.sessionCreate).toHaveBeenCalledWith({
        data: {
          hash: createHashFromString(created.hash),
          botId: 'bot-1',
          expiresAt: new Date(created.expiresAt),
        },
      });
      const storedHash = prisma.sessionCreate.mock.calls[0][0].data.hash;
      expect(storedHash).not.toBe(created.hash);
    });

    it('rejects when no active login bot is configured', async () => {
      prisma.telegramBotFindFirst.mockResolvedValue(null);

      await expectDomainError(
        service.createSession(),
        ERROR_CODES.TELEGRAM_LOGIN_UNAVAILABLE,
        ERROR_MESSAGES.TELEGRAM_LOGIN_UNAVAILABLE,
      );
      expect(prisma.sessionCreate).not.toHaveBeenCalled();
    });
  });

  describe('getSessionStatus', () => {
    it('rejects an unknown hash with 404 domain error', async () => {
      prisma.sessionFindUnique.mockResolvedValue(null);

      await expectDomainError(
        service.getSessionStatus('unknown-hash'),
        ERROR_CODES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
      );
      expect(prisma.sessionFindUnique).toHaveBeenCalledWith({
        where: { hash: createHashFromString('unknown-hash') },
      });
    });

    it('returns PENDING without a key and without consuming', async () => {
      prisma.sessionFindUnique.mockResolvedValue(sessionRow());

      const result = await service.getSessionStatus('raw-hash');

      expect(result.status).toBe('PENDING');
      expect(result.apiKey).toBeUndefined();
      expect(prisma.sessionUpdateMany).not.toHaveBeenCalled();
      expect(prisma.apiKeyFindUnique).not.toHaveBeenCalled();
    });

    it('returns EXPIRED once expiresAt has passed, even for CONFIRMED rows', async () => {
      prisma.sessionFindUnique.mockResolvedValue(
        sessionRow({
          status: 'CONFIRMED',
          apiKeyId: 'key-1',
          expiresAt: new Date(Date.now() - 1000),
        }),
      );

      const result = await service.getSessionStatus('raw-hash');

      expect(result.status).toBe('EXPIRED');
      expect(result.apiKey).toBeUndefined();
      expect(prisma.sessionUpdateMany).not.toHaveBeenCalled();
    });

    it('returns CONFIRMED with the apiKey once and atomically consumes the session', async () => {
      prisma.sessionFindUnique.mockResolvedValue(
        sessionRow({ status: 'CONFIRMED', apiKeyId: 'key-1' }),
      );
      prisma.sessionUpdateMany.mockResolvedValue({ count: 1 });
      prisma.apiKeyFindUnique.mockResolvedValue(apiKeyRow());

      const result = await service.getSessionStatus('raw-hash');

      expect(result.status).toBe('CONFIRMED');
      expect(result.apiKey).toBe('sk-key-1');
      expect(prisma.sessionUpdateMany).toHaveBeenCalledWith({
        where: {
          hash: createHashFromString('raw-hash'),
          status: 'CONFIRMED',
        },
        data: { status: 'CONSUMED', consumedAt: expect.any(Date) },
      });
      expect(prisma.apiKeyFindUnique).toHaveBeenCalledWith({
        where: { id: 'key-1' },
      });
    });

    it('returns CONSUMED without a key when a concurrent poll already consumed', async () => {
      prisma.sessionFindUnique.mockResolvedValue(
        sessionRow({ status: 'CONFIRMED', apiKeyId: 'key-1' }),
      );
      prisma.sessionUpdateMany.mockResolvedValue({ count: 0 });

      const result = await service.getSessionStatus('raw-hash');

      expect(result.status).toBe('CONSUMED');
      expect(result.apiKey).toBeUndefined();
      expect(prisma.apiKeyFindUnique).not.toHaveBeenCalled();
    });

    it('returns CONSUMED for an already consumed session without touching it', async () => {
      prisma.sessionFindUnique.mockResolvedValue(
        sessionRow({ status: 'CONSUMED' }),
      );

      const result = await service.getSessionStatus('raw-hash');

      expect(result.status).toBe('CONSUMED');
      expect(result.apiKey).toBeUndefined();
      expect(prisma.sessionUpdateMany).not.toHaveBeenCalled();
    });
  });

  describe('confirmLogin', () => {
    it('confirms the session, creates a USER account and issues a key in one transaction', async () => {
      prisma.sessionUpdateMany.mockResolvedValue({ count: 1 });
      prisma.identityFindUnique.mockResolvedValue(null);
      prisma.userCreate.mockResolvedValue({
        id: 'user-1',
        isActive: true,
        telegramBotId: 'bot-1',
        telegramChatId: 'chat-1',
      });
      prisma.identityCreate.mockResolvedValue({ id: 'identity-1' });
      prisma.apiKeyCreate.mockResolvedValue(apiKeyRow());
      prisma.sessionUpdate.mockResolvedValue(sessionRow());

      const result = await service.confirmLogin(
        'bot-1',
        'raw-hash',
        '555',
        'chat-1',
      );

      expect(result).toEqual({ userId: 'user-1', apiKeyId: 'key-1' });
      expect(prisma.transaction).toHaveBeenCalledTimes(1);
      expect(prisma.sessionUpdateMany).toHaveBeenCalledWith({
        where: {
          hash: createHashFromString('raw-hash'),
          botId: 'bot-1',
          status: 'PENDING',
          expiresAt: { gt: expect.any(Date) },
        },
        data: { status: 'CONFIRMED', confirmedAt: expect.any(Date) },
      });
      expect(prisma.userCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          email: 'telegram-555@telegram.local',
          role: 'USER',
          isActive: true,
          telegramBotId: 'bot-1',
          telegramChatId: 'chat-1',
          password: expect.any(String),
        }),
      });
      expect(prisma.identityCreate).toHaveBeenCalledWith({
        data: { telegramUserId: '555', userId: 'user-1' },
      });
      expect(prisma.apiKeyCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          name: 'Telegram login',
          isActive: true,
          expiresAt: null,
          key: expect.any(String),
        }),
      });
      expect(prisma.sessionUpdate).toHaveBeenCalledWith({
        where: { hash: createHashFromString('raw-hash') },
        data: { userId: 'user-1', apiKeyId: 'key-1' },
      });
    });

    it('reuses the existing user and preserves another Telegram bot target', async () => {
      prisma.sessionUpdateMany.mockResolvedValue({ count: 1 });
      prisma.identityFindUnique.mockResolvedValue({
        telegramUserId: '555',
        userId: 'user-existing',
        user: {
          id: 'user-existing',
          isActive: true,
          telegramBotId: 'bot-other',
        },
      });
      prisma.apiKeyCreate.mockResolvedValue(apiKeyRow('key-2'));
      prisma.sessionUpdate.mockResolvedValue(sessionRow());

      const result = await service.confirmLogin(
        'bot-1',
        'raw-hash',
        '555',
        'chat-1',
      );

      expect(result.userId).toBe('user-existing');
      expect(result.apiKeyId).toBe('key-2');
      expect(prisma.userCreate).not.toHaveBeenCalled();
      expect(prisma.identityCreate).not.toHaveBeenCalled();
      expect(prisma.userUpdate).not.toHaveBeenCalled();
      expect(prisma.apiKeyCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ userId: 'user-existing' }),
      });
    });

    it('binds the chat to the auth bot when the existing user has no target', async () => {
      prisma.sessionUpdateMany.mockResolvedValue({ count: 1 });
      prisma.identityFindUnique.mockResolvedValue({
        telegramUserId: '555',
        userId: 'user-existing',
        user: {
          id: 'user-existing',
          isActive: true,
          telegramBotId: null,
        },
      });
      prisma.apiKeyCreate.mockResolvedValue(apiKeyRow('key-2'));
      prisma.sessionUpdate.mockResolvedValue(sessionRow());

      await service.confirmLogin('bot-1', 'raw-hash', '555', 'chat-1');

      expect(prisma.userUpdate).toHaveBeenCalledWith({
        where: { id: 'user-existing' },
        data: { telegramBotId: 'bot-1', telegramChatId: 'chat-1' },
      });
    });

    it('issues a new key on every repeated login without duplicating the user', async () => {
      prisma.sessionUpdateMany.mockResolvedValue({ count: 1 });
      prisma.identityFindUnique.mockResolvedValue({
        telegramUserId: '555',
        userId: 'user-existing',
        user: {
          id: 'user-existing',
          isActive: true,
          telegramBotId: 'bot-other',
        },
      });
      prisma.apiKeyCreate
        .mockResolvedValueOnce(apiKeyRow('key-1'))
        .mockResolvedValueOnce(apiKeyRow('key-2'));
      prisma.sessionUpdate.mockResolvedValue(sessionRow());

      const first = await service.confirmLogin(
        'bot-1',
        'raw-hash',
        '555',
        'chat-1',
      );
      const second = await service.confirmLogin(
        'bot-1',
        'raw-hash-2',
        '555',
        'chat-1',
      );

      expect(first.apiKeyId).toBe('key-1');
      expect(second.apiKeyId).toBe('key-2');
      expect(prisma.userCreate).not.toHaveBeenCalled();
      expect(prisma.apiKeyCreate).toHaveBeenCalledTimes(2);
    });

    it('rejects an inactive linked user without issuing a key', async () => {
      prisma.sessionUpdateMany.mockResolvedValue({ count: 1 });
      prisma.identityFindUnique.mockResolvedValue({
        telegramUserId: '555',
        userId: 'user-existing',
        user: {
          id: 'user-existing',
          isActive: false,
          telegramBotId: null,
        },
      });

      const error = await expectDomainError(
        service.confirmLogin('bot-1', 'raw-hash', '555', 'chat-1'),
        ERROR_CODES.TELEGRAM_LOGIN_UNAVAILABLE,
        ERROR_MESSAGES.TELEGRAM_LOGIN_UNAVAILABLE,
      );

      expect(error.kind).toBe('FORBIDDEN');
      expect(prisma.userUpdate).not.toHaveBeenCalled();
      expect(prisma.apiKeyCreate).not.toHaveBeenCalled();
      expect(prisma.sessionUpdate).not.toHaveBeenCalled();
    });

    it('rejects invalid, foreign, used or expired hashes before touching the user', async () => {
      prisma.sessionUpdateMany.mockResolvedValue({ count: 0 });

      await expectDomainError(
        service.confirmLogin('bot-1', 'bad-hash', '555', 'chat-1'),
        ERROR_CODES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
      );
      expect(prisma.identityFindUnique).not.toHaveBeenCalled();
      expect(prisma.userCreate).not.toHaveBeenCalled();
      expect(prisma.apiKeyCreate).not.toHaveBeenCalled();
    });
  });
});
