import { firstValueFrom, Subject, take, toArray } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELIVERY_FAILURE_NOTICE } from '../../constants/delivery.constants.js';
import { AppError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { ChatEventsService } from './chat-events.service.js';
import { ChatService } from './chat.service.js';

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
  const conversationFindUnique = vi.fn();
  const conversationUpsert = vi.fn();
  const messageCreate = vi.fn();
  const messageUpdateMany = vi.fn();
  const botPluginTaskCreate = vi.fn();
  const telegramBotFindUnique = vi.fn();
  const $transaction = vi.fn(async (fn: (tx: unknown) => unknown) =>
    fn({
      message: { create: messageCreate },
      botPluginTask: { create: botPluginTaskCreate },
    }),
  );

  return {
    instance: {
      conversation: {
        findUnique: conversationFindUnique,
        upsert: conversationUpsert,
      },
      message: {
        create: messageCreate,
        updateMany: messageUpdateMany,
      },
      botPluginTask: {
        create: botPluginTaskCreate,
      },
      telegramBot: {
        findUnique: telegramBotFindUnique,
      },
      $transaction,
    },
    conversationFindUnique,
    conversationUpsert,
    messageCreate,
    messageUpdateMany,
    botPluginTaskCreate,
    telegramBotFindUnique,
    $transaction,
  };
};

const makeUser = (id = 'user-1') => ({
  id,
  email: 'test@example.com',
  password: 'hashed',
  role: 'USER' as const,
  isActive: true,
  timezone: null,
  language: 'en' as const,
  telegramBotId: null,
  telegramChatId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const makeChatEventsMock = () => {
  const subject = new Subject<any>();
  const publish = vi.fn((event) => subject.next(event));
  const streamByConversation = vi.fn((_id: string) => subject.asObservable());
  const streamAll = vi.fn(() => subject.asObservable());

  return {
    publish,
    streamByConversation,
    streamAll,
    subject,
    instance: {
      publish,
      streamByConversation,
      streamAll,
    } as unknown as ChatEventsService,
  };
};

const makeBotPluginsMock = () => {
  const dispatchAndReply = vi.fn().mockResolvedValue(undefined);
  const buildMainMenu = vi.fn().mockReturnValue({
    text: 'KaufmanBot main menu',
    buttons: [{ title: 'Settings', callbackData: 'menu:open:settings' }],
  });

  return {
    dispatchAndReply,
    buildMainMenu,
    instance: { dispatchAndReply, buildMainMenu } as unknown as any,
  };
};

describe('ChatService', () => {
  let prismaMock: ReturnType<typeof makePrismaMock>;
  let chatEventsMock: ReturnType<typeof makeChatEventsMock>;
  let botPluginsMock: ReturnType<typeof makeBotPluginsMock>;
  let service: ChatService;

  beforeEach(() => {
    prismaMock = makePrismaMock();
    chatEventsMock = makeChatEventsMock();
    botPluginsMock = makeBotPluginsMock();
    service = new ChatService(
      prismaMock.instance as any,
      chatEventsMock.instance,
      botPluginsMock.instance,
    );
  });

  describe('getHistory', () => {
    it('should return empty array when no conversation exists', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue(null);
      const user = makeUser();

      const result = await service.getHistory(user);

      expect(result).toEqual([]);
    });

    it('excludes kind=BUTTON rows from the user history (Prisma where filter)', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
        messages: [
          {
            id: 'msg-1',
            conversationId: 'conv-1',
            senderRole: 'BOT',
            kind: 'TEXT',
            content: 'Hi',
            buttons: [{ title: 'Да', callbackData: 'yes' }],
            readAt: null,
            createdAt: new Date('2024-01-01'),
          },
        ],
      });
      prismaMock.messageUpdateMany.mockResolvedValue({ count: 0 });

      const result = await service.getHistory(makeUser());

      // The findUnique include call MUST ask for a where filter that
      // excludes BUTTON rows — otherwise callbacks leak into history.
      expect(prismaMock.conversationFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1' },
          include: {
            messages: expect.objectContaining({
              where: { kind: { not: 'BUTTON' } },
              orderBy: { createdAt: 'asc' },
            }),
          },
        }),
      );
      expect(result[0].buttons).toEqual([{ title: 'Да', callbackData: 'yes' }]);
    });

    it('should mark bot messages as read', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
        messages: [],
      });
      prismaMock.messageUpdateMany.mockResolvedValue({ count: 0 });

      const user = makeUser();
      await service.getHistory(user);

      expect(prismaMock.messageUpdateMany).toHaveBeenCalledWith({
        where: {
          conversationId: 'conv-1',
          senderRole: 'BOT',
          readAt: null,
        },
        data: { readAt: expect.any(Date) },
      });
    });

    it('maps replyTo and deliveredTo from the joined rows and channel snapshot', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
        messages: [
          {
            id: 'msg-1',
            conversationId: 'conv-1',
            senderRole: 'USER',
            kind: 'TEXT',
            content: 'question',
            buttons: null,
            channel: 'WEB',
            botName: null,
            operatorEmail: null,
            readAt: null,
            createdAt: new Date('2024-01-01'),
          },
          {
            id: 'msg-2',
            conversationId: 'conv-1',
            senderRole: 'BOT',
            kind: 'TEXT',
            content: 'answer',
            buttons: null,
            channel: 'TELEGRAM',
            botName: 'Kaufman Bot',
            operatorEmail: null,
            readAt: null,
            createdAt: new Date('2024-01-02'),
            replyTo: {
              id: 'msg-1',
              senderRole: 'USER',
              content: 'question',
            },
          },
        ],
      });
      prismaMock.messageUpdateMany.mockResolvedValue({ count: 0 });

      const result = await service.getHistory(makeUser());

      expect(result[0].deliveredTo).toEqual(['WEB']);
      expect(result[0].replyTo).toBeNull();
      expect(result[1].deliveredTo).toEqual(['WEB', 'TELEGRAM']);
      expect(result[1].replyTo).toEqual({
        id: 'msg-1',
        senderRole: 'USER',
        content: 'question',
      });
    });

    it('sanitizes joined delivery failures into the friendly notice (design D13)', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
        messages: [
          {
            id: 'msg-1',
            conversationId: 'conv-1',
            senderRole: 'BOT',
            kind: 'TEXT',
            content: '',
            buttons: [{ title: 'Да', callbackData: 'yes' }],
            channel: 'TELEGRAM',
            botName: 'Kaufman Bot',
            operatorEmail: null,
            readAt: null,
            createdAt: new Date('2024-01-01'),
            deliveryErrors: [
              {
                channel: 'TELEGRAM',
                error: 'Bad Request: message text is empty',
                createdAt: new Date('2024-01-01'),
              },
            ],
          },
        ],
      });
      prismaMock.messageUpdateMany.mockResolvedValue({ count: 0 });

      const result = await service.getHistory(makeUser());

      // The history join asks for the failure rows so the mapper can flag them.
      expect(prismaMock.conversationFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          include: {
            messages: expect.objectContaining({
              include: expect.objectContaining({ deliveryErrors: true }),
            }),
          },
        }),
      );
      // The user learns THAT delivery failed, never HOW.
      expect(result[0].deliveryNotice).toBe(DELIVERY_FAILURE_NOTICE);
      expect(result[0].deliveryErrors).toEqual([]);
      expect(JSON.stringify(result)).not.toContain('message text is empty');
    });

    it('keeps deliveryNotice null when every delivery succeeded', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
        messages: [
          {
            id: 'msg-1',
            conversationId: 'conv-1',
            senderRole: 'BOT',
            kind: 'TEXT',
            content: 'Delivered',
            buttons: null,
            channel: 'TELEGRAM',
            botName: 'Kaufman Bot',
            operatorEmail: null,
            readAt: null,
            createdAt: new Date('2024-01-01'),
            deliveryErrors: [],
          },
        ],
      });
      prismaMock.messageUpdateMany.mockResolvedValue({ count: 0 });

      const result = await service.getHistory(makeUser());

      expect(result[0].deliveryNotice).toBeNull();
    });
  });

  describe('sendMessage', () => {
    it('should throw the domain validation error when content is empty', async () => {
      await expectDomainError(
        service.sendMessage(makeUser(), ''),
        ERROR_CODES.CHAT_MESSAGE_EMPTY,
        ERROR_MESSAGES.CHAT_MESSAGE_EMPTY,
      );
      await expectDomainError(
        service.sendMessage(makeUser(), '   '),
        ERROR_CODES.CHAT_MESSAGE_EMPTY,
        ERROR_MESSAGES.CHAT_MESSAGE_EMPTY,
      );
    });

    it('treats a non-string content as empty (schema preprocess)', async () => {
      await expectDomainError(
        service.sendMessage(makeUser(), 42 as unknown as string),
        ERROR_CODES.CHAT_MESSAGE_EMPTY,
        ERROR_MESSAGES.CHAT_MESSAGE_EMPTY,
      );
    });

    it('should throw the domain validation error when content exceeds max length', async () => {
      const longContent = 'a'.repeat(4001);

      await expectDomainError(
        service.sendMessage(makeUser(), longContent),
        ERROR_CODES.CHAT_MESSAGE_TOO_LONG,
        ERROR_MESSAGES.CHAT_MESSAGE_TOO_LONG(4000),
      );
    });

    it('should create conversation lazily on first message', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        readAt: null,
        createdAt: new Date('2024-01-01'),
      });

      const user = makeUser();
      await service.sendMessage(user, 'Hello');

      expect(prismaMock.conversationUpsert).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        update: {},
        create: { userId: 'user-1' },
      });
    });

    it('should persist the message and publish an event (kind=TEXT)', async () => {
      const createdAt = new Date('2024-01-01T00:00:00Z');
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
        readAt: null,
        createdAt,
      });

      const user = makeUser();
      const result = await service.sendMessage(user, 'Hello');

      expect(result.id).toBe('msg-1');
      expect(result.content).toBe('Hello');
      expect(result.createdAt).toBe(createdAt.toISOString());

      expect(chatEventsMock.publish).toHaveBeenCalledWith({
        conversationId: 'conv-1',
        messageId: 'msg-1',
        senderRole: 'USER',
        content: 'Hello',
        createdAt: createdAt.toISOString(),
        kind: 'TEXT',
        buttons: null,
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
      });

      expect(botPluginsMock.dispatchAndReply).toHaveBeenCalledWith(
        'conv-1',
        expect.objectContaining({ id: 'user-1' }),
        'Hello',
        'msg-1',
        'TEXT',
        'WEB',
      );
    });

    it('should dispatch the trimmed content to plugins', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        channel: 'WEB',
        readAt: null,
        createdAt: new Date(),
      });

      await service.sendMessage(makeUser(), '  Hello  ');

      expect(botPluginsMock.dispatchAndReply).toHaveBeenCalledWith(
        'conv-1',
        expect.anything(),
        'Hello',
        'msg-1',
        'TEXT',
        'WEB',
      );
    });

    it('should not fail the send when the plugin dispatch fails', async () => {
      botPluginsMock.dispatchAndReply.mockRejectedValue(
        new Error('dispatch exploded'),
      );
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        readAt: null,
        createdAt: new Date(),
      });

      const result = await service.sendMessage(makeUser(), 'Hello');

      expect(result.id).toBe('msg-1');
      expect(result.content).toBe('Hello');
    });

    it('should snapshot the Telegram bot name when the user writes from Telegram', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-tg',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        channel: 'TELEGRAM',
        botName: 'Second Bot',
        operatorEmail: null,
        readAt: null,
        createdAt: new Date('2024-01-01'),
      });

      await service.sendMessage(makeUser(), 'Hello', {
        channel: 'TELEGRAM',
        botName: 'Second Bot',
        telegramMessageId: 4242,
      });

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: 'USER',
          kind: 'TEXT',
          content: 'Hello',
          channel: 'TELEGRAM',
          botName: 'Second Bot',
          telegramMessageId: 4242,
        },
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'TELEGRAM',
          botName: 'Second Bot',
        }),
      );
    });

    it('passes the trigger channel snapshot to the plugin dispatcher', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-tg',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        channel: 'TELEGRAM',
        botName: 'Second Bot',
        operatorEmail: null,
        readAt: null,
        createdAt: new Date('2024-01-01'),
      });

      await service.sendMessage(makeUser(), 'Hello', {
        channel: 'TELEGRAM',
        botName: 'Second Bot',
        telegramMessageId: 4242,
      });

      expect(botPluginsMock.dispatchAndReply).toHaveBeenCalledWith(
        'conv-1',
        expect.anything(),
        'Hello',
        'msg-tg',
        'TEXT',
        'TELEGRAM',
      );
    });

    it('should snapshot telegramMessageId as null for a WEB message', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-web',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        readAt: null,
        createdAt: new Date(),
      });

      await service.sendMessage(makeUser(), 'Hello');

      expect(prismaMock.messageCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ telegramMessageId: null }),
        }),
      );
    });

    it('should trim whitespace from content', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        readAt: null,
        createdAt: new Date(),
      });

      const user = makeUser();
      await service.sendMessage(user, '  Hello  ');

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: 'USER',
          kind: 'TEXT',
          content: 'Hello',
          channel: 'WEB',
          botName: null,
          telegramMessageId: null,
        },
      });
    });

    it('should create the plugin task in the same transaction as the message', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        readAt: null,
        createdAt: new Date(),
      });

      await service.sendMessage(makeUser(), 'Hello');

      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.botPluginTaskCreate).toHaveBeenCalledWith({
        data: { messageId: 'msg-1' },
      });
    });

    it('should not accept the message when task creation fails', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'Hello',
        readAt: null,
        createdAt: new Date(),
      });
      prismaMock.botPluginTaskCreate.mockRejectedValue(
        new Error('task insert failed'),
      );

      await expect(service.sendMessage(makeUser(), 'Hello')).rejects.toThrow(
        'task insert failed',
      );
      // The transaction rolls back: no event, no plugin dispatch
      expect(chatEventsMock.publish).not.toHaveBeenCalled();
      expect(botPluginsMock.dispatchAndReply).not.toHaveBeenCalled();
    });
  });

  describe('sendStartMenu', () => {
    const menu = {
      text: 'KaufmanBot main menu',
      buttons: [{ title: 'Settings', callbackData: 'menu:open:settings' }],
    };

    it('persists and publishes the main menu for a Telegram binding source', async () => {
      botPluginsMock.buildMainMenu.mockReturnValue(menu);
      const createdAt = new Date('2026-01-01T00:00:00Z');
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-menu',
        conversationId: 'conv-1',
        senderRole: 'BOT',
        kind: 'TEXT',
        content: menu.text,
        buttons: menu.buttons,
        channel: 'TELEGRAM',
        botName: 'Kaufman Bot',
        operatorEmail: null,
        readAt: null,
        createdAt,
      });

      const user = makeUser();
      const result = await service.sendStartMenu(user, {
        channel: 'TELEGRAM',
        botName: 'Kaufman Bot',
      });

      expect(botPluginsMock.buildMainMenu).toHaveBeenCalledWith(user);
      expect(prismaMock.conversationUpsert).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        update: {},
        create: { userId: 'user-1' },
      });
      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: 'BOT',
          kind: 'TEXT',
          content: menu.text,
          buttons: menu.buttons,
          channel: 'TELEGRAM',
          botName: 'Kaufman Bot',
          operatorEmail: null,
        },
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: 'conv-1',
          messageId: 'msg-menu',
          senderRole: 'BOT',
          content: menu.text,
          kind: 'TEXT',
          buttons: menu.buttons,
          channel: 'TELEGRAM',
          botName: 'Kaufman Bot',
          operatorEmail: null,
        }),
      );
      expect(result.id).toBe('msg-menu');
      // The menu is not a user trigger: no outbox task and no plugin dispatch.
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
      expect(prismaMock.botPluginTaskCreate).not.toHaveBeenCalled();
      expect(botPluginsMock.dispatchAndReply).not.toHaveBeenCalled();
    });

    it('defaults to a WEB snapshot without botName', async () => {
      botPluginsMock.buildMainMenu.mockReturnValue(menu);
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-menu',
        conversationId: 'conv-1',
        senderRole: 'BOT',
        kind: 'TEXT',
        content: menu.text,
        buttons: menu.buttons,
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
        readAt: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      });

      await service.sendStartMenu(makeUser());

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ channel: 'WEB', botName: null }),
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({ channel: 'WEB', botName: null }),
      );
    });
  });

  describe('submitButtonCallback', () => {
    it('should persist the click with its outbox task and dispatch it as a button', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-cb',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'BUTTON',
        content: 'settings:language:ru',
        channel: 'WEB',
        botName: null,
        operatorEmail: null,
        readAt: null,
        createdAt: new Date('2024-01-01'),
      });

      const result = await service.submitButtonCallback(makeUser(), {
        callbackData: 'settings:language:ru',
      });

      expect(result.id).toBe('msg-cb');
      expect(result.content).toBe('settings:language:ru');
      expect(result.senderRole).toBe('USER');

      // Same atomic acceptance as a typed message: click + outbox task.
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
      expect(prismaMock.botPluginTaskCreate).toHaveBeenCalledWith({
        data: { messageId: 'msg-cb' },
      });
      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: 'USER',
          kind: 'BUTTON',
          content: 'settings:language:ru',
          channel: 'WEB',
          botName: null,
          telegramMessageId: null,
        },
      });

      // The payload reaches the dispatcher as a button, so only plugins that
      // opted into callbacks can answer it.
      expect(botPluginsMock.dispatchAndReply).toHaveBeenCalledWith(
        'conv-1',
        expect.objectContaining({ id: 'user-1' }),
        'settings:language:ru',
        'msg-cb',
        'BUTTON',
        'WEB',
      );

      // Event is published with kind=BUTTON so user-stream filters drop it.
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: 'conv-1',
          messageId: 'msg-cb',
          senderRole: 'USER',
          content: 'settings:language:ru',
          kind: 'BUTTON',
          buttons: null,
          channel: 'WEB',
          botName: null,
          operatorEmail: null,
        }),
      );
    });

    it('should snapshot the Telegram bot name for a callback pressed in Telegram', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-cb',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'BUTTON',
        content: 'ping',
        channel: 'TELEGRAM',
        botName: 'Second Bot',
        operatorEmail: null,
        readAt: null,
        createdAt: new Date('2024-01-01'),
      });

      await service.submitButtonCallback(
        makeUser(),
        { callbackData: 'ping' },
        { channel: 'TELEGRAM', botName: 'Second Bot', telegramMessageId: 77 },
      );

      expect(prismaMock.messageCreate).toHaveBeenCalledWith({
        data: {
          conversationId: 'conv-1',
          senderRole: 'USER',
          kind: 'BUTTON',
          content: 'ping',
          channel: 'TELEGRAM',
          botName: 'Second Bot',
          telegramMessageId: 77,
        },
      });
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'TELEGRAM',
          botName: 'Second Bot',
        }),
      );
    });

    it('should not fail the click when the plugin dispatch fails', async () => {
      prismaMock.conversationUpsert.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-cb',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'BUTTON',
        content: 'ping',
        readAt: null,
        createdAt: new Date('2024-01-01'),
      });
      botPluginsMock.dispatchAndReply.mockRejectedValue(
        new Error('dispatch exploded'),
      );

      // The click still succeeds: the plugin error is only logged.
      await expect(
        service.submitButtonCallback(makeUser(), { callbackData: 'ping' }),
      ).resolves.toMatchObject({ id: 'msg-cb' });
    });

    it('rejects empty callbackData', async () => {
      await expectDomainError(
        service.submitButtonCallback(makeUser(), { callbackData: '   ' }),
        ERROR_CODES.CHAT_CALLBACK_EMPTY,
        ERROR_MESSAGES.CHAT_CALLBACK_EMPTY,
      );
      expect(prismaMock.messageCreate).not.toHaveBeenCalled();
      expect(botPluginsMock.dispatchAndReply).not.toHaveBeenCalled();
    });

    it(`rejects callbackData longer than 256 characters`, async () => {
      await expectDomainError(
        service.submitButtonCallback(makeUser(), {
          callbackData: 'x'.repeat(257),
        }),
        ERROR_CODES.CHAT_CALLBACK_TOO_LONG,
        ERROR_MESSAGES.CHAT_CALLBACK_TOO_LONG(256),
      );
    });
  });

  describe('streamEvents (BUTTON suppression)', () => {
    it('does not forward kind=BUTTON events to the user subscriber', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });

      const stream$ = service.streamEvents(makeUser());
      const collected = firstValueFrom(stream$.pipe(take(2), toArray()));

      // streamEvents resolves the user's conversation via a Promise before
      // subscribing to the ChatEvents bus; wait for that microtask to flush
      // so the following subject.next() calls actually reach the subscriber.
      await new Promise((r) => setImmediate(r));

      // Emit one ordinary TEXT bot event and one suppressed BUTTON event.
      chatEventsMock.subject.next({
        conversationId: 'conv-1',
        messageId: 'msg-bot',
        senderRole: 'BOT',
        content: 'hello',
        createdAt: new Date().toISOString(),
        kind: 'TEXT',
        buttons: null,
      });
      chatEventsMock.subject.next({
        conversationId: 'conv-1',
        messageId: 'msg-cb',
        senderRole: 'USER',
        content: 'ping',
        createdAt: new Date().toISOString(),
        kind: 'BUTTON',
        buttons: null,
      });
      // And one more TEXT event to guarantee take(2) resolves after
      // the BUTTON was filtered out; without suppression take(2) would
      // have consumed [msg-bot, msg-cb] and this third event would
      // remain unread — so its presence asserts the filter runs.
      chatEventsMock.subject.next({
        conversationId: 'conv-1',
        messageId: 'msg-bot2',
        senderRole: 'BOT',
        content: 'again',
        createdAt: new Date().toISOString(),
        kind: 'TEXT',
        buttons: null,
      });

      const received = await collected;
      expect(received.map((e) => e.messageId)).toEqual(['msg-bot', 'msg-bot2']);
    });

    it('sanitizes DELIVERY_ERROR into the friendly notice and strips the raw payload (design D13)', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });

      const stream$ = service.streamEvents(makeUser());
      const collected = firstValueFrom(stream$.pipe(take(1), toArray()));

      await new Promise((r) => setImmediate(r));

      // A bus DELIVERY_ERROR carries the full technical snapshot — the user
      // stream must never see it, only the friendly notice.
      chatEventsMock.subject.next({
        conversationId: 'conv-1',
        messageId: 'msg-bot',
        senderRole: 'BOT',
        content: '',
        createdAt: new Date().toISOString(),
        kind: 'DELIVERY_ERROR',
        buttons: null,
        channel: null,
        deliveryError: {
          channel: 'TELEGRAM',
          error: 'Bad Request: message text is empty',
          createdAt: new Date().toISOString(),
        },
      });

      const received = await collected;
      expect(received).toHaveLength(1);
      expect(received[0].messageId).toBe('msg-bot');
      expect(received[0].deliveryNotice).toBe(DELIVERY_FAILURE_NOTICE);
      // The raw snapshot is stripped by the mapper schema (not declared).
      expect(received[0]).not.toHaveProperty('deliveryError');
      expect(JSON.stringify(received)).not.toContain('message text is empty');
    });

    it('keeps deliveryNotice null on ordinary TEXT events', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue({
        id: 'conv-1',
        userId: 'user-1',
      });

      const stream$ = service.streamEvents(makeUser());
      const collected = firstValueFrom(stream$.pipe(take(1), toArray()));

      await new Promise((r) => setImmediate(r));

      chatEventsMock.subject.next({
        conversationId: 'conv-1',
        messageId: 'msg-bot',
        senderRole: 'BOT',
        content: 'hello',
        createdAt: new Date().toISOString(),
        kind: 'TEXT',
        buttons: null,
        channel: 'TELEGRAM',
      });

      const received = await collected;
      expect(received[0].deliveryNotice).toBeNull();
    });
  });

  describe('getConversationByUserId', () => {
    it('should throw the domain not-found error when conversation does not exist', async () => {
      prismaMock.conversationFindUnique.mockResolvedValue(null);

      await expectDomainError(
        service.getConversationByUserId('unknown-user'),
        ERROR_CODES.CHAT_CONVERSATION_NOT_FOUND,
        ERROR_MESSAGES.CHAT_CONVERSATION_NOT_FOUND,
      );
    });

    it('should return the conversation when it exists', async () => {
      const conversation = {
        id: 'conv-1',
        userId: 'user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      prismaMock.conversationFindUnique.mockResolvedValue(conversation);

      const result = await service.getConversationByUserId('user-1');

      expect(result).toEqual(conversation);
    });
  });

  // ─── Transport gate (design D4) ──────────────────────────────────────

  describe('transport gate (409)', () => {
    it('sendMessage throws 409 when assigned bot is disabled', async () => {
      const user = { ...makeUser(), telegramBotId: 'bot-1' };
      prismaMock.telegramBotFindUnique.mockResolvedValue({ isActive: false });

      await expectDomainError(
        service.sendMessage(user as any, 'hello'),
        ERROR_CODES.CHAT_TRANSPORT_DISABLED,
        ERROR_MESSAGES.CHAT_TRANSPORT_DISABLED,
      );
      // Message should NOT be written
      expect(prismaMock.conversationUpsert).not.toHaveBeenCalled();
    });

    it('sendMessage succeeds when assigned bot is active', async () => {
      const user = { ...makeUser(), telegramBotId: 'bot-1' };
      prismaMock.telegramBotFindUnique.mockResolvedValue({ isActive: true });
      prismaMock.conversationUpsert.mockResolvedValue({ id: 'conv-1' });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'hello',
        buttons: null,
        createdAt: new Date(),
        readAt: null,
      });
      prismaMock.botPluginTaskCreate.mockResolvedValue({});

      const result = await service.sendMessage(user as any, 'hello');

      expect(result.content).toBe('hello');
      expect(prismaMock.telegramBotFindUnique).toHaveBeenCalledWith({
        where: { id: 'bot-1' },
        select: { isActive: true },
      });
    });

    it('sendMessage succeeds for mock-target user (telegramBotId null)', async () => {
      const user = makeUser(); // telegramBotId: null
      prismaMock.conversationUpsert.mockResolvedValue({ id: 'conv-1' });
      prismaMock.messageCreate.mockResolvedValue({
        id: 'msg-1',
        conversationId: 'conv-1',
        senderRole: 'USER',
        kind: 'TEXT',
        content: 'hi',
        buttons: null,
        createdAt: new Date(),
        readAt: null,
      });
      prismaMock.botPluginTaskCreate.mockResolvedValue({});

      const result = await service.sendMessage(user as any, 'hi');

      expect(result.content).toBe('hi');
      // Should not query telegramBot at all for mock users
      expect(prismaMock.telegramBotFindUnique).not.toHaveBeenCalled();
    });

    it('submitButtonCallback throws 409 when assigned bot is disabled', async () => {
      const user = { ...makeUser(), telegramBotId: 'bot-2' };
      prismaMock.telegramBotFindUnique.mockResolvedValue({ isActive: false });

      await expectDomainError(
        service.submitButtonCallback(user as any, { callbackData: 'test' }),
        ERROR_CODES.CHAT_TRANSPORT_DISABLED,
        ERROR_MESSAGES.CHAT_TRANSPORT_DISABLED,
      );
    });
  });
});
