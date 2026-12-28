import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ValidationError } from '../../../errors/app-error.js';
import { ERROR_CODES } from '../../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../../errors/error-messages.js';
import type { TelegramSender } from '../../../interfaces/telegram-sender.interface.js';
import type { TelegramLoginService } from '../../services/telegram-login.service.js';
import type { TelegramSenderRegistry } from '../../services/telegram-sender-registry.service.js';
import {
  AUTH_REPLY_TIMEOUT_MS,
  TelegramAuthPlugin,
} from './telegram-auth.plugin.js';

const baseContext = (update: unknown) => ({
  botId: 'bot-1',
  botToken: '123:token',
  botName: 'Auth Bot',
  update: update as any,
});

describe('TelegramAuthPlugin', () => {
  let loginMock: { confirmLogin: ReturnType<typeof vi.fn> };
  let sender: TelegramSender & {
    sendMessage: ReturnType<typeof vi.fn>;
    answerCallbackQuery: ReturnType<typeof vi.fn>;
  };
  let registryMock: { getOrCreateSender: ReturnType<typeof vi.fn> };
  let plugin: TelegramAuthPlugin;

  beforeEach(() => {
    loginMock = { confirmLogin: vi.fn().mockResolvedValue({}) };
    sender = {
      sendMessage: vi.fn().mockResolvedValue(1),
      editMessageText: vi.fn().mockResolvedValue(undefined),
      answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
    };
    registryMock = { getOrCreateSender: vi.fn().mockReturnValue(sender) };
    plugin = new TelegramAuthPlugin(
      loginMock as unknown as TelegramLoginService,
      registryMock as unknown as TelegramSenderRegistry,
    );
  });

  it('confirms /start <hash> and replies with success', async () => {
    await plugin.handle(
      baseContext({
        message: {
          text: '/start raw-hash',
          chat: { id: 777 },
          from: { id: 555 },
        },
      }),
    );

    expect(loginMock.confirmLogin).toHaveBeenCalledWith(
      'bot-1',
      'raw-hash',
      '555',
      '777',
    );
    expect(sender.sendMessage).toHaveBeenCalledWith(
      '777',
      expect.stringContaining('Вход выполнен'),
    );
  });

  it('replies with an error when the hash is rejected and does not throw', async () => {
    loginMock.confirmLogin.mockRejectedValue(
      new ValidationError(
        ERROR_CODES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
        ERROR_MESSAGES.TELEGRAM_LOGIN_SESSION_NOT_FOUND,
      ),
    );

    await plugin.handle(
      baseContext({
        message: {
          text: '/start bad-hash',
          chat: { id: 777 },
          from: { id: 555 },
        },
      }),
    );

    expect(sender.sendMessage).toHaveBeenCalledWith(
      '777',
      expect.stringContaining('недействительна'),
    );
  });

  it('answers a callback query and sends a hint without confirming', async () => {
    await plugin.handle(
      baseContext({
        callback_query: {
          id: 'cq-1',
          data: 'anything',
          message: { chat: { id: 777 } },
          from: { id: 555 },
        },
      }),
    );

    expect(sender.answerCallbackQuery).toHaveBeenCalledWith('cq-1');
    expect(sender.sendMessage).toHaveBeenCalledWith(
      '777',
      expect.stringContaining('Войти с помощью Telegram'),
    );
    expect(loginMock.confirmLogin).not.toHaveBeenCalled();
  });

  it('still sends a hint when answering the callback fails', async () => {
    sender.answerCallbackQuery.mockRejectedValue(new Error('network'));

    await plugin.handle(
      baseContext({
        callback_query: {
          id: 'cq-1',
          message: { chat: { id: 777 } },
        },
      }),
    );

    expect(sender.sendMessage).toHaveBeenCalledWith(
      '777',
      expect.stringContaining('Войти с помощью Telegram'),
    );
  });

  it('sends a hint for /start without hash and for arbitrary text', async () => {
    await plugin.handle(
      baseContext({
        message: { text: '/start', chat: { id: 777 }, from: { id: 555 } },
      }),
    );
    await plugin.handle(
      baseContext({
        message: { text: 'hello', chat: { id: 777 }, from: { id: 555 } },
      }),
    );

    expect(loginMock.confirmLogin).not.toHaveBeenCalled();
    expect(sender.sendMessage).toHaveBeenNthCalledWith(
      1,
      '777',
      expect.stringContaining('Войти с помощью Telegram'),
    );
    expect(sender.sendMessage).toHaveBeenNthCalledWith(
      2,
      '777',
      expect.stringContaining('Войти с помощью Telegram'),
    );
  });

  it('ignores updates without text or callback query', async () => {
    await plugin.handle(baseContext({ edited_message: { text: 'x' } }));

    expect(loginMock.confirmLogin).not.toHaveBeenCalled();
    expect(sender.sendMessage).not.toHaveBeenCalled();
  });

  it('keeps a confirmed login successful when the reply send fails', async () => {
    sender.sendMessage.mockRejectedValue(new Error('telegram down'));

    await expect(
      plugin.handle(
        baseContext({
          message: {
            text: '/start raw-hash',
            chat: { id: 777 },
            from: { id: 555 },
          },
        }),
      ),
    ).resolves.toBeUndefined();
    expect(loginMock.confirmLogin).toHaveBeenCalledTimes(1);
  });

  it('bounds a hanging Telegram reply with a short timeout', async () => {
    vi.useFakeTimers();
    try {
      sender.sendMessage.mockReturnValue(new Promise(() => {}));
      const promise = plugin.handle(
        baseContext({
          message: {
            text: '/start raw-hash',
            chat: { id: 777 },
            from: { id: 555 },
          },
        }),
      );
      await vi.advanceTimersByTimeAsync(AUTH_REPLY_TIMEOUT_MS + 1);
      await expect(promise).resolves.toBeUndefined();
      expect(loginMock.confirmLogin).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
