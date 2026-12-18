import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiKeysService } from '../../crud/services/api-keys.service.js';
import {
  ConflictError,
  UnauthorizedError,
  ValidationError,
} from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import type { ApiKey, User } from '../../generated/prisma/client.js';
import type { Language } from '../../generated/prisma/enums.js';
import { AuthService } from './auth.service.js';

const makePrismaMock = () => {
  const userUpdate = vi.fn();
  const userFindUnique = vi.fn();
  const userCreate = vi.fn();
  const telegramBotFindUnique = vi.fn();
  return {
    userUpdate,
    userFindUnique,
    userCreate,
    telegramBotFindUnique,
    instance: {
      user: {
        update: userUpdate,
        findUnique: userFindUnique,
        create: userCreate,
      },
      telegramBot: { findUnique: telegramBotFindUnique },
    } as unknown as never,
  };
};

const makeApiKeysMock = () => {
  const toDto = vi.fn().mockReturnValue({
    id: 'key-1',
    key: 'sk-masked…',
    name: 'Default key',
    isActive: true,
    expiresAt: null,
  });
  const createForUser = vi
    .fn()
    .mockResolvedValue({ id: 'new-key', key: 'sk-new' });
  const findActiveByKey = vi.fn();
  return {
    toDto,
    createForUser,
    findActiveByKey,
    instance: {
      toDto,
      createForUser,
      findActiveByKey,
    } as unknown as ApiKeysService,
  };
};

const makeUser = (
  timezone: string | null = null,
  language: Language = 'en',
  telegramBotId: string | null = null,
) =>
  ({
    id: 'user-1',
    email: 'test@example.com',
    password: 'hashed',
    role: 'USER',
    isActive: true,
    timezone,
    language,
    telegramBotId,
    createdAt: new Date(),
    updatedAt: new Date(),
  }) as User;

const apiKey = { id: 'key-1' } as ApiKey;

describe('AuthService.register', () => {
  let prismaMock: ReturnType<typeof makePrismaMock>;
  let apiKeysMock: ReturnType<typeof makeApiKeysMock>;
  let service: AuthService;

  beforeEach(() => {
    prismaMock = makePrismaMock();
    apiKeysMock = makeApiKeysMock();
    service = new AuthService(prismaMock.instance, apiKeysMock.instance);
  });

  it('creates a USER account with a normalized e-mail and the default key', async () => {
    prismaMock.userFindUnique.mockResolvedValue(null);
    prismaMock.userCreate.mockResolvedValue(makeUser());

    await service.register({
      email: '  New@Example.COM ',
      password: '  e2e-password-123  ',
    });

    expect(prismaMock.userCreate).toHaveBeenCalledWith({
      data: {
        email: 'new@example.com',
        password: expect.any(String),
        role: 'USER',
      },
    });
    expect(apiKeysMock.createForUser).toHaveBeenCalledWith('user-1', {
      name: 'Default key',
    });
  });

  it('rejects a malformed e-mail with the domain validation error', async () => {
    let caught: unknown;
    try {
      await service.register({
        email: 'not-an-e-mail',
        password: 'e2e-password-123',
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).code).toBe(
      ERROR_CODES.AUTH_EMAIL_INVALID,
    );
    expect((caught as ValidationError).message).toBe(
      ERROR_MESSAGES.AUTH_EMAIL_INVALID,
    );
    expect(prismaMock.userCreate).not.toHaveBeenCalled();
  });

  it('rejects a short password with the domain validation error', async () => {
    let caught: unknown;
    try {
      await service.register({ email: 'a@b.co', password: 'short' });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).code).toBe(
      ERROR_CODES.AUTH_PASSWORD_TOO_SHORT,
    );
    expect((caught as ValidationError).message).toBe(
      ERROR_MESSAGES.AUTH_PASSWORD_TOO_SHORT(8),
    );
  });

  it('rejects an already taken e-mail with the domain conflict error', async () => {
    prismaMock.userFindUnique.mockResolvedValue(makeUser());

    let caught: unknown;
    try {
      await service.register({
        email: 'test@example.com',
        password: 'e2e-password-123',
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ConflictError);
    expect((caught as ConflictError).code).toBe(ERROR_CODES.AUTH_EMAIL_TAKEN);
    expect((caught as ConflictError).message).toBe(
      ERROR_MESSAGES.AUTH_EMAIL_TAKEN,
    );
  });
});

describe('AuthService.login', () => {
  let prismaMock: ReturnType<typeof makePrismaMock>;
  let apiKeysMock: ReturnType<typeof makeApiKeysMock>;
  let service: AuthService;

  beforeEach(() => {
    prismaMock = makePrismaMock();
    apiKeysMock = makeApiKeysMock();
    service = new AuthService(prismaMock.instance, apiKeysMock.instance);
  });

  it('rejects a missing or empty key with the domain validation error', async () => {
    let caught: unknown;
    try {
      await service.login({ apiKey: '   ' });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).code).toBe(
      ERROR_CODES.AUTH_API_KEY_REQUIRED,
    );
    expect((caught as ValidationError).message).toBe(
      ERROR_MESSAGES.AUTH_API_KEY_REQUIRED,
    );
  });

  it('rejects an unknown key with the domain unauthorized error', async () => {
    apiKeysMock.findActiveByKey.mockResolvedValue({ status: 'rejected' });

    let caught: unknown;
    try {
      await service.login({ apiKey: 'sk-unknown' });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(UnauthorizedError);
    expect((caught as UnauthorizedError).code).toBe(
      ERROR_CODES.AUTH_API_KEY_INVALID,
    );
    expect((caught as UnauthorizedError).message).toBe(
      ERROR_MESSAGES.AUTH_API_KEY_INVALID,
    );
  });

  it('returns the profile with the resolved Telegram bot name', async () => {
    apiKeysMock.findActiveByKey.mockResolvedValue({
      status: 'value',
      value: { user: makeUser(null, 'en', 'bot-1'), apiKey },
    });
    prismaMock.telegramBotFindUnique.mockResolvedValue({ name: 'My Bot' });

    const result = await service.login({ apiKey: 'sk-1' });

    expect(result.user.telegramBotName).toBe('My Bot');
    expect(result.user.telegramBotId).toBe('bot-1');
    expect(apiKeysMock.toDto).toHaveBeenCalledWith(apiKey);
  });
});

describe('AuthService.updateProfile', () => {
  let prismaMock: ReturnType<typeof makePrismaMock>;
  let apiKeysMock: ReturnType<typeof makeApiKeysMock>;
  let service: AuthService;

  beforeEach(() => {
    prismaMock = makePrismaMock();
    apiKeysMock = makeApiKeysMock();
    service = new AuthService(prismaMock.instance, apiKeysMock.instance);
  });

  it('stores a valid IANA time zone (trimmed) and returns the profile', async () => {
    const updated = makeUser('Europe/Moscow');
    prismaMock.userUpdate.mockResolvedValue(updated);

    const result = await service.updateProfile(makeUser(), apiKey, {
      timezone: '  Europe/Moscow  ',
    });

    expect(prismaMock.userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { timezone: 'Europe/Moscow', language: 'en' },
    });
    expect(result.user.timezone).toBe('Europe/Moscow');
    expect(apiKeysMock.toDto).toHaveBeenCalledWith(apiKey);
  });

  it('rejects a non-IANA time zone without touching the account', async () => {
    let caught: unknown;
    try {
      await service.updateProfile(makeUser(), apiKey, {
        timezone: 'Mars/Olympus',
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).code).toBe(
      ERROR_CODES.AUTH_TIMEZONE_INVALID,
    );
    expect((caught as ValidationError).message).toBe(
      ERROR_MESSAGES.AUTH_TIMEZONE_INVALID('Mars/Olympus'),
    );
    expect(prismaMock.userUpdate).not.toHaveBeenCalled();
  });

  it('rejects an empty time zone without touching the account', async () => {
    let caught: unknown;
    try {
      await service.updateProfile(makeUser(), apiKey, { timezone: '   ' });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).code).toBe(
      ERROR_CODES.AUTH_TIMEZONE_EMPTY,
    );
    expect((caught as ValidationError).message).toBe(
      ERROR_MESSAGES.AUTH_TIMEZONE_EMPTY,
    );
    expect(prismaMock.userUpdate).not.toHaveBeenCalled();
  });

  it('clears the time zone when null is sent', async () => {
    prismaMock.userUpdate.mockResolvedValue(makeUser(null));

    const result = await service.updateProfile(
      makeUser('Europe/Moscow'),
      apiKey,
      { timezone: null },
    );

    expect(prismaMock.userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { timezone: null, language: 'en' },
    });
    expect(result.user.timezone).toBeNull();
  });

  it('keeps the stored time zone when the field is absent', async () => {
    prismaMock.userUpdate.mockResolvedValue(makeUser('Europe/Moscow'));

    const result = await service.updateProfile(
      makeUser('Europe/Moscow'),
      apiKey,
      {},
    );

    expect(prismaMock.userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { timezone: 'Europe/Moscow', language: 'en' },
    });
    expect(result.user.timezone).toBe('Europe/Moscow');
  });

  it('stores a supported language (trimmed, case insensitive)', async () => {
    prismaMock.userUpdate.mockResolvedValue(makeUser(null, 'ru'));

    const result = await service.updateProfile(makeUser(), apiKey, {
      language: ' RU ',
    });

    expect(prismaMock.userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { timezone: null, language: 'ru' },
    });
    expect(result.user.language).toBe('ru');
  });

  it('rejects a language outside the supported set without touching the account', async () => {
    let caught: unknown;
    try {
      await service.updateProfile(makeUser(), apiKey, { language: 'de' });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).code).toBe(
      ERROR_CODES.AUTH_LANGUAGE_UNSUPPORTED,
    );
    expect((caught as ValidationError).message).toBe(
      ERROR_MESSAGES.AUTH_LANGUAGE_UNSUPPORTED(['en', 'ru']),
    );
    expect(prismaMock.userUpdate).not.toHaveBeenCalled();
  });

  it('keeps the stored language when the field is absent', async () => {
    prismaMock.userUpdate.mockResolvedValue(makeUser('Europe/Moscow', 'ru'));

    const result = await service.updateProfile(
      makeUser('Europe/Moscow', 'ru'),
      apiKey,
      { timezone: 'Europe/Moscow' },
    );

    expect(prismaMock.userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { timezone: 'Europe/Moscow', language: 'ru' },
    });
    expect(result.user.language).toBe('ru');
  });

  it('writes time zone and language in a single update', async () => {
    prismaMock.userUpdate.mockResolvedValue(makeUser('Europe/Berlin', 'ru'));

    await service.updateProfile(makeUser(), apiKey, {
      timezone: 'Europe/Berlin',
      language: 'ru',
    });

    expect(prismaMock.userUpdate).toHaveBeenCalledTimes(1);
    expect(prismaMock.userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { timezone: 'Europe/Berlin', language: 'ru' },
    });
  });
});
