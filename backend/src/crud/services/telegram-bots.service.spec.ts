import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { TelegramBotsService } from './telegram-bots.service.js';

/** Asserts the promise rejects with a domain error carrying code+message. */
const expectDomainError = async (
  promise: Promise<unknown>,
  code: string,
  message: string,
): Promise<void> => {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect((caught as AppError).code).toBe(code);
  expect((caught as AppError).message).toBe(message);
};

const makePrismaMock = () => {
  const create = vi.fn();
  const findMany = vi.fn();
  const findFirst = vi.fn();
  const findUnique = vi.fn();
  const updateMany = vi.fn();
  const remove = vi.fn();
  const transaction = vi.fn();

  const instance = {
    telegramBot: {
      create,
      findMany,
      findFirst,
      findUnique,
      updateMany,
      delete: remove,
    },
    $transaction: transaction,
  } as any;
  transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
    callback(instance),
  );

  return {
    instance,
    create,
    findMany,
    findFirst,
    findUnique,
    updateMany,
    remove,
    transaction,
  };
};

function baseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'bot-1',
    ownerId: 'admin-1',
    name: 'Support Bot',
    botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
    botUsername: 'support_bot',
    isActive: true,
    pluginType: 'CHAT',
    isLoginActive: false,
    webhookSecret: 'secret-abc',
    settings: { greeting: 'hello' },
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    ...overrides,
  };
}

describe('TelegramBotsService', () => {
  let prisma: ReturnType<typeof makePrismaMock>;
  let service: TelegramBotsService;

  beforeEach(() => {
    prisma = makePrismaMock();
    service = new TelegramBotsService(prisma.instance);
  });

  describe('create', () => {
    it('persists a bot and returns a DTO with masked token', async () => {
      prisma.create.mockResolvedValue(baseRow());

      const result = await service.create('admin-1', {
        name: 'Support Bot',
        botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
        botUsername: 'support_bot',
      });

      expect(prisma.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          ownerId: 'admin-1',
          name: 'Support Bot',
          botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
          botUsername: 'support_bot',
          isActive: true,
        }),
      });
      // Token is masked: first 6 + '…' + last 4
      expect(result.botToken).toBe('123456…wxyz');
      expect(result.name).toBe('Support Bot');
    });

    it('rejects an empty name', async () => {
      await expectDomainError(
        service.create('admin-1', { name: '   ', botToken: 'valid-token' }),
        ERROR_CODES.TELEGRAM_BOT_NAME_EMPTY,
        ERROR_MESSAGES.TELEGRAM_BOT_NAME_EMPTY,
      );
    });

    it('rejects an empty token', async () => {
      await expectDomainError(
        service.create('admin-1', { name: 'ok', botToken: '' }),
        ERROR_CODES.TELEGRAM_BOT_TOKEN_EMPTY,
        ERROR_MESSAGES.TELEGRAM_BOT_TOKEN_EMPTY,
      );
    });
  });

  describe('listForOwner', () => {
    it('filters by ownerId and returns masked tokens', async () => {
      prisma.findMany.mockResolvedValue([baseRow(), baseRow({ id: 'bot-2' })]);

      const result = await service.listForOwner('admin-1');

      expect(prisma.findMany).toHaveBeenCalledWith({
        where: { ownerId: 'admin-1' },
        orderBy: { updatedAt: 'desc' },
      });
      expect(result).toHaveLength(2);
      expect(result[0].botToken).toContain('…');
    });

    it('returns empty array when owner has no bots', async () => {
      prisma.findMany.mockResolvedValue([]);
      const result = await service.listForOwner('admin-1');
      expect(result).toEqual([]);
    });
  });

  describe('get', () => {
    it('returns bot when found by id+ownerId', async () => {
      prisma.findFirst.mockResolvedValue(baseRow());

      const result = await service.get('admin-1', 'bot-1');

      expect(prisma.findFirst).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
      });
      expect(result.id).toBe('bot-1');
    });

    it('throws NotFound for missing or foreign bot', async () => {
      prisma.findFirst.mockResolvedValue(null);

      await expectDomainError(
        service.get('admin-2', 'bot-1'),
        ERROR_CODES.TELEGRAM_BOT_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_BOT_NOT_FOUND,
      );
    });
  });

  describe('update', () => {
    it('issues conditional updateMany scoped by ownerId', async () => {
      prisma.updateMany.mockResolvedValue({ count: 1 });
      prisma.findFirst.mockResolvedValue(baseRow({ name: 'Renamed' }));

      const result = await service.update('admin-1', 'bot-1', {
        name: 'Renamed',
      });

      expect(prisma.updateMany).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
        data: { name: 'Renamed' },
      });
      expect(result.name).toBe('Renamed');
    });

    it('throws NotFound when updateMany matches zero rows', async () => {
      prisma.updateMany.mockResolvedValue({ count: 0 });

      await expectDomainError(
        service.update('admin-2', 'bot-1', { name: 'X' }),
        ERROR_CODES.TELEGRAM_BOT_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_BOT_NOT_FOUND,
      );
    });

    it('rejects an empty body (no fields)', async () => {
      await expectDomainError(
        service.update('admin-1', 'bot-1', {}),
        ERROR_CODES.TELEGRAM_BOT_UPDATE_EMPTY,
        ERROR_MESSAGES.TELEGRAM_BOT_UPDATE_EMPTY,
      );
    });

    it('toggles isActive', async () => {
      prisma.updateMany.mockResolvedValue({ count: 1 });
      prisma.findFirst.mockResolvedValue(baseRow({ isActive: false }));

      const result = await service.update('admin-1', 'bot-1', {
        isActive: false,
      });

      expect(prisma.updateMany).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
        data: { isActive: false },
      });
      expect(result.isActive).toBe(false);
    });
  });

  describe('remove', () => {
    it('finds the bot and deletes it, returning the raw token', async () => {
      prisma.findFirst.mockResolvedValue({
        botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
      });
      prisma.remove.mockResolvedValue(baseRow());

      const result = await service.remove('admin-1', 'bot-1');

      expect(prisma.findFirst).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
        select: { botToken: true },
      });
      expect(prisma.remove).toHaveBeenCalledWith({ where: { id: 'bot-1' } });
      expect(result.botToken).toBe('123456789:AAHabcdefghijklmnopqrstuvwxyz');
    });

    it('throws NotFound for missing or foreign bot', async () => {
      prisma.findFirst.mockResolvedValue(null);

      await expectDomainError(
        service.remove('admin-2', 'bot-1'),
        ERROR_CODES.TELEGRAM_BOT_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_BOT_NOT_FOUND,
      );
    });
  });

  describe('pluginType and login-active invariants', () => {
    it('defaults pluginType to CHAT and isLoginActive to false on create', async () => {
      prisma.create.mockResolvedValue(baseRow());

      await service.create('admin-1', {
        name: 'Support Bot',
        botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
      });

      expect(prisma.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          pluginType: 'CHAT',
          isLoginActive: false,
        }),
      });
    });

    it('creates an AUTH bot with the requested pluginType', async () => {
      prisma.create.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', isLoginActive: false }),
      );

      const result = await service.create('admin-1', {
        name: 'Login bot',
        botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
        pluginType: 'AUTH',
      });

      expect(prisma.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ pluginType: 'AUTH' }),
      });
      expect(result.pluginType).toBe('AUTH');
      expect(result.isLoginActive).toBe(false);
    });

    it('creates a MIXED bot with the requested pluginType', async () => {
      prisma.create.mockResolvedValue(
        baseRow({ pluginType: 'MIXED', isLoginActive: false }),
      );

      const result = await service.create('admin-1', {
        name: 'Mixed bot',
        botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
        botUsername: 'mixed_bot',
        pluginType: 'MIXED',
      });

      expect(prisma.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ pluginType: 'MIXED' }),
      });
      expect(result.pluginType).toBe('MIXED');
      expect(result.isLoginActive).toBe(false);
    });

    it('rejects an invalid pluginType on create without touching storage', async () => {
      await expectDomainError(
        service.create('admin-1', {
          name: 'Bot',
          botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
          pluginType: 'OTHER' as never,
        }),
        ERROR_CODES.TELEGRAM_BOT_PLUGIN_TYPE_INVALID,
        ERROR_MESSAGES.TELEGRAM_BOT_PLUGIN_TYPE_INVALID,
      );
      expect(prisma.create).not.toHaveBeenCalled();
    });

    it('rejects creating an ineligible bot as login active', async () => {
      await expectDomainError(
        service.create('admin-1', {
          name: 'Chat bot',
          botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
          botUsername: 'chat_bot',
          pluginType: 'CHAT',
          isLoginActive: true,
        }),
        ERROR_CODES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
        ERROR_MESSAGES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
      );
      expect(prisma.create).not.toHaveBeenCalled();
    });

    it('rejects login active create for an AUTH bot without username or disabled', async () => {
      await expectDomainError(
        service.create('admin-1', {
          name: 'Login bot',
          botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
          pluginType: 'AUTH',
          isLoginActive: true,
        }),
        ERROR_CODES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
        ERROR_MESSAGES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
      );
      await expectDomainError(
        service.create('admin-1', {
          name: 'Login bot',
          botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
          botUsername: 'login_bot',
          pluginType: 'AUTH',
          isActive: false,
          isLoginActive: true,
        }),
        ERROR_CODES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
        ERROR_MESSAGES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
      );
      expect(prisma.create).not.toHaveBeenCalled();
    });

    it('resets other login-active bots in the same transaction on create', async () => {
      prisma.updateMany.mockResolvedValue({ count: 1 });
      prisma.create.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', isLoginActive: true }),
      );

      const result = await service.create('admin-1', {
        name: 'Login bot',
        botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
        botUsername: 'login_bot',
        pluginType: 'AUTH',
        isLoginActive: true,
      });

      expect(prisma.transaction).toHaveBeenCalledTimes(1);
      expect(prisma.updateMany).toHaveBeenCalledWith({
        where: { isLoginActive: true },
        data: { isLoginActive: false },
      });
      expect(prisma.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          pluginType: 'AUTH',
          isLoginActive: true,
        }),
      });
      expect(result.isLoginActive).toBe(true);
    });

    it('allows login active create for an active MIXED bot with username', async () => {
      prisma.updateMany.mockResolvedValue({ count: 1 });
      prisma.create.mockResolvedValue(
        baseRow({ pluginType: 'MIXED', isLoginActive: true }),
      );

      const result = await service.create('admin-1', {
        name: 'Mixed login bot',
        botToken: '123456789:AAHabcdefghijklmnopqrstuvwxyz',
        botUsername: 'mixed_login_bot',
        pluginType: 'MIXED',
        isLoginActive: true,
      });

      expect(prisma.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          pluginType: 'MIXED',
          isLoginActive: true,
        }),
      });
      expect(result.isLoginActive).toBe(true);
    });

    it('rejects an invalid pluginType on update', async () => {
      await expectDomainError(
        service.update('admin-1', 'bot-1', {
          pluginType: 'NOPE' as never,
        }),
        ERROR_CODES.TELEGRAM_BOT_PLUGIN_TYPE_INVALID,
        ERROR_MESSAGES.TELEGRAM_BOT_PLUGIN_TYPE_INVALID,
      );
      expect(prisma.updateMany).not.toHaveBeenCalled();
    });

    it('rejects enabling login active for a CHAT bot without changes', async () => {
      prisma.findFirst.mockResolvedValue(baseRow());

      await expectDomainError(
        service.update('admin-1', 'bot-1', { isLoginActive: true }),
        ERROR_CODES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
        ERROR_MESSAGES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
      );
      expect(prisma.updateMany).not.toHaveBeenCalled();
    });

    it('rejects enabling login active when disabling the bot in the same patch', async () => {
      prisma.findFirst.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', botUsername: 'login_bot' }),
      );

      await expectDomainError(
        service.update('admin-1', 'bot-1', {
          isActive: false,
          isLoginActive: true,
        }),
        ERROR_CODES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
        ERROR_MESSAGES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
      );
      expect(prisma.updateMany).not.toHaveBeenCalled();
    });

    it('rejects enabling login active when clearing botUsername in the same patch', async () => {
      prisma.findFirst.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', botUsername: 'login_bot' }),
      );

      await expectDomainError(
        service.update('admin-1', 'bot-1', {
          botUsername: null,
          isLoginActive: true,
        }),
        ERROR_CODES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
        ERROR_MESSAGES.TELEGRAM_BOT_LOGIN_NOT_ELIGIBLE,
      );
      expect(prisma.updateMany).not.toHaveBeenCalled();
    });

    it('enables login active and resets other bots in a transaction', async () => {
      prisma.findFirst.mockResolvedValue(
        baseRow({
          pluginType: 'AUTH',
          botUsername: 'login_bot',
          isLoginActive: false,
        }),
      );
      prisma.updateMany.mockResolvedValue({ count: 1 });

      await service.update('admin-1', 'bot-1', { isLoginActive: true });

      expect(prisma.transaction).toHaveBeenCalledTimes(1);
      expect(prisma.updateMany).toHaveBeenNthCalledWith(1, {
        where: { isLoginActive: true, id: { not: 'bot-1' } },
        data: { isLoginActive: false },
      });
      expect(prisma.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: 'bot-1', ownerId: 'admin-1' },
        data: { isLoginActive: true },
      });
    });

    it('auto-resets isLoginActive when the bot is disabled', async () => {
      prisma.findFirst.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', isLoginActive: true }),
      );
      prisma.updateMany.mockResolvedValue({ count: 1 });

      await service.update('admin-1', 'bot-1', { isActive: false });

      expect(prisma.updateMany).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
        data: { isActive: false, isLoginActive: false },
      });
      expect(prisma.transaction).not.toHaveBeenCalled();
    });

    it('auto-resets isLoginActive when switching the type to CHAT', async () => {
      prisma.findFirst.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', isLoginActive: true }),
      );
      prisma.updateMany.mockResolvedValue({ count: 1 });

      await service.update('admin-1', 'bot-1', { pluginType: 'CHAT' });

      expect(prisma.updateMany).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
        data: { pluginType: 'CHAT', isLoginActive: false },
      });
    });

    it('auto-resets isLoginActive when botUsername is cleared', async () => {
      prisma.findFirst.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', isLoginActive: true }),
      );
      prisma.updateMany.mockResolvedValue({ count: 1 });

      await service.update('admin-1', 'bot-1', { botUsername: null });

      expect(prisma.updateMany).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
        data: { botUsername: null, isLoginActive: false },
      });
    });

    it('keeps isLoginActive when unrelated fields change for an eligible bot', async () => {
      prisma.findFirst.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', isLoginActive: true }),
      );
      prisma.updateMany.mockResolvedValue({ count: 1 });

      await service.update('admin-1', 'bot-1', { name: 'Renamed' });

      expect(prisma.updateMany).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
        data: { name: 'Renamed' },
      });
    });

    it('allows turning isLoginActive off manually', async () => {
      prisma.findFirst.mockResolvedValue(
        baseRow({ pluginType: 'AUTH', isLoginActive: true }),
      );
      prisma.updateMany.mockResolvedValue({ count: 1 });

      await service.update('admin-1', 'bot-1', { isLoginActive: false });

      expect(prisma.updateMany).toHaveBeenCalledWith({
        where: { id: 'bot-1', ownerId: 'admin-1' },
        data: { isLoginActive: false },
      });
    });
  });

  describe('token masking', () => {
    it('short tokens (<=10 chars) are fully masked', async () => {
      prisma.create.mockResolvedValue(baseRow({ botToken: 'short123' }));

      const result = await service.create('admin-1', {
        name: 'Test',
        botToken: 'short123',
      });

      expect(result.botToken).toBe('…');
    });

    it('long tokens show first 6 + … + last 4', async () => {
      prisma.create.mockResolvedValue(
        baseRow({ botToken: '1234567890abcdef' }),
      );

      const result = await service.create('admin-1', {
        name: 'Test',
        botToken: '1234567890abcdef',
      });

      expect(result.botToken).toBe('123456…cdef');
    });
  });

  describe('settings round-trip', () => {
    it('stores and returns settings as-is', async () => {
      const settings = { theme: 'dark', maxRetries: 3 };
      prisma.create.mockResolvedValue(baseRow({ settings }));

      const result = await service.create('admin-1', {
        name: 'Test',
        botToken: 'valid-token-here-1234',
        settings,
      });

      expect(result.settings).toEqual(settings);
    });

    it('null settings is stored as null and returned as null', async () => {
      prisma.create.mockResolvedValue(baseRow({ settings: null }));

      const result = await service.create('admin-1', {
        name: 'Test',
        botToken: 'valid-token-here-1234',
        settings: null,
      });

      expect(result.settings).toBeNull();
    });
  });
});
