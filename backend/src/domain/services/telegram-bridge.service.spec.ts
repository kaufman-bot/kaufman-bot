import { Subject } from 'rxjs';
import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TelegramSender } from '../../interfaces/telegram-sender.interface.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { ChatEvent } from '../interfaces/chat-event.interface.js';
import type { TelegramBotUpdateHandler } from '../plugins/telegram-bot-handler.interface.js';
import type { ChatEventsService } from './chat-events.service.js';
import type { ChatService } from './chat.service.js';
import type { TelegramBindingService } from './telegram-binding.service.js';
import { TelegramBridgeService } from './telegram-bridge.service.js';
import { TelegramSenderRegistry } from './telegram-sender-registry.service.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const makePrismaMock = () => ({
  conversation: {
    findUnique: vi.fn(),
  },
  telegramBot: {
    findUnique: vi.fn(),
  },
  user: {
    findFirst: vi.fn(),
  },
  message: {
    findUnique: vi.fn(),
    update: vi.fn().mockResolvedValue({}),
  },
  messageDeliveryError: {
    create: vi.fn().mockResolvedValue({}),
  },
});

const makeSenderMock = (): TelegramSender & {
  sendMessage: Mock;
  editMessageText: Mock;
} => ({
  // grammY resolves with the sent message; the sender narrows it to message_id.
  sendMessage: vi.fn().mockResolvedValue(101),
  editMessageText: vi.fn().mockResolvedValue(undefined),
  answerCallbackQuery: vi.fn().mockResolvedValue(undefined),
});

const makeChatEvent = (overrides: Partial<ChatEvent> = {}): ChatEvent => ({
  conversationId: 'conv-1',
  messageId: 'msg-1',
  senderRole: 'BOT',
  content: 'Hello from bot',
  createdAt: new Date().toISOString(),
  kind: 'TEXT',
  buttons: null,
  ...overrides,
});

// ─── Test suite ───────────────────────────────────────────────────────────────

describe('TelegramBridgeService', () => {
  let prismaMock: ReturnType<typeof makePrismaMock>;
  let subject: Subject<ChatEvent>;
  let chatEventsMock: {
    streamAll: ReturnType<typeof vi.fn>;
    publish: ReturnType<typeof vi.fn>;
  };
  let chatServiceMock: {
    sendMessage: ReturnType<typeof vi.fn>;
    submitButtonCallback: ReturnType<typeof vi.fn>;
    sendStartMenu: ReturnType<typeof vi.fn>;
  };
  let bindingMock: { consumeToken: ReturnType<typeof vi.fn> };
  let senderRegistry: TelegramSenderRegistry;
  let authHandlerMock: {
    pluginType: 'AUTH';
    handle: ReturnType<typeof vi.fn>;
  };
  let senderMock: TelegramSender & {
    sendMessage: Mock;
    editMessageText: Mock;
  };
  let service: TelegramBridgeService;

  beforeEach(() => {
    prismaMock = makePrismaMock();
    subject = new Subject<ChatEvent>();
    chatEventsMock = {
      streamAll: vi.fn(() => subject.asObservable()),
      publish: vi.fn(),
    };
    chatServiceMock = {
      sendMessage: vi.fn().mockResolvedValue({ id: 'msg-x' }),
      submitButtonCallback: vi.fn().mockResolvedValue({ id: 'msg-y' }),
      sendStartMenu: vi.fn().mockResolvedValue({ id: 'msg-menu' }),
    };
    bindingMock = { consumeToken: vi.fn().mockResolvedValue(true) };
    senderMock = makeSenderMock();
    senderRegistry = new TelegramSenderRegistry();
    // Spy on the registry factory to avoid real grammy instantiation.
    vi.spyOn(senderRegistry as any, 'createSender').mockReturnValue(senderMock);
    authHandlerMock = {
      pluginType: 'AUTH',
      handle: vi.fn().mockResolvedValue(undefined),
    };

    service = new TelegramBridgeService(
      prismaMock as unknown as PrismaService,
      chatEventsMock as unknown as ChatEventsService,
      chatServiceMock as unknown as ChatService,
      bindingMock as unknown as TelegramBindingService,
      senderRegistry,
      [authHandlerMock as unknown as TelegramBotUpdateHandler],
    );

    // Trigger bootstrap to set up the outgoing subscription.
    service.onApplicationBootstrap();
  });

  // ─── Outgoing ─────────────────────────────────────────────────────────────

  describe('outgoing (BOT → Telegram)', () => {
    beforeEach(() => {
      prismaMock.conversation.findUnique.mockResolvedValue({
        user: { id: 'user-1', telegramBotId: 'bot-1', telegramChatId: '999' },
      });
      prismaMock.telegramBot.findUnique.mockResolvedValue({
        id: 'bot-1',
        isActive: true,
        botToken: 'fake-token',
      });
    });

    it('forwards BOT message to Telegram when user is bound and bot is active', async () => {
      subject.next(makeChatEvent({ content: 'Hi there', channel: 'TELEGRAM' }));
      // Allow microtask to resolve.
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).toHaveBeenCalledWith(
        '999',
        'Hi there',
        undefined,
      );
      // The delivered id is stored on the row for later in-place edits.
      expect(prismaMock.message.update).toHaveBeenCalledWith({
        where: { id: 'msg-1' },
        data: { telegramMessageId: 101 },
      });
    });

    it('does NOT forward events whose channel snapshot is not TELEGRAM', async () => {
      // WEB snapshot (operator reply to a web target) and legacy null
      // snapshots both stay web-only (design D3).
      subject.next(makeChatEvent({ channel: 'WEB' }));
      await new Promise((r) => setImmediate(r));
      subject.next(makeChatEvent({ channel: null }));
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).not.toHaveBeenCalled();
      // The gate runs before any lookup.
      expect(prismaMock.conversation.findUnique).not.toHaveBeenCalled();
    });

    it('forwards a reply with reply_to_message_id when the quoted target has a telegramMessageId snapshot', async () => {
      subject.next(
        makeChatEvent({
          channel: 'TELEGRAM',
          replyTo: {
            id: 'msg-u1',
            senderRole: 'USER',
            content: 'question',
            channel: 'TELEGRAM',
            telegramMessageId: 42,
          },
        }),
      );
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).toHaveBeenCalledWith(
        '999',
        'Hello from bot',
        undefined,
        42,
      );
    });

    it('omits reply_to_message_id when the quoted target has no telegramMessageId snapshot', async () => {
      subject.next(
        makeChatEvent({
          channel: 'TELEGRAM',
          replyTo: {
            id: 'msg-u1',
            senderRole: 'USER',
            content: 'question',
            channel: 'WEB',
            telegramMessageId: null,
          },
        }),
      );
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).toHaveBeenCalledWith(
        '999',
        'Hello from bot',
        undefined,
      );
    });

    it('retries without reply_to_message_id when Telegram rejects the reply reference', async () => {
      senderMock.sendMessage
        .mockRejectedValueOnce(
          new Error('Bad Request: message to be replied not found'),
        )
        .mockResolvedValue(undefined);

      subject.next(
        makeChatEvent({
          channel: 'TELEGRAM',
          replyTo: {
            id: 'msg-u1',
            senderRole: 'USER',
            content: 'question',
            channel: 'TELEGRAM',
            telegramMessageId: 42,
          },
        }),
      );
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).toHaveBeenCalledTimes(2);
      expect(senderMock.sendMessage).toHaveBeenNthCalledWith(
        1,
        '999',
        'Hello from bot',
        undefined,
        42,
      );
      expect(senderMock.sendMessage).toHaveBeenNthCalledWith(
        2,
        '999',
        'Hello from bot',
        undefined,
      );
    });

    it('delivers an edited event in place when the row has a telegramMessageId', async () => {
      prismaMock.message.findUnique.mockResolvedValue({
        telegramMessageId: 555,
      });

      subject.next(
        makeChatEvent({
          content: 'Step 2',
          channel: 'TELEGRAM',
          edited: true,
          buttons: [{ title: 'Next', callbackData: 'taxi:page:2' }],
        }),
      );
      await new Promise((r) => setImmediate(r));

      expect(senderMock.editMessageText).toHaveBeenCalledWith(
        '999',
        555,
        'Step 2',
        [{ title: 'Next', callbackData: 'taxi:page:2' }],
      );
      expect(senderMock.sendMessage).not.toHaveBeenCalled();
      // The Telegram message_id is unchanged by an edit — no backfill.
      expect(prismaMock.message.update).not.toHaveBeenCalled();
    });

    it('falls back to a new message with id backfill when the edited row has no telegramMessageId', async () => {
      prismaMock.message.findUnique.mockResolvedValue({
        telegramMessageId: null,
      });

      subject.next(
        makeChatEvent({ content: 'Step 2', channel: 'TELEGRAM', edited: true }),
      );
      await new Promise((r) => setImmediate(r));

      expect(senderMock.editMessageText).not.toHaveBeenCalled();
      expect(senderMock.sendMessage).toHaveBeenCalledWith(
        '999',
        'Step 2',
        undefined,
      );
      expect(prismaMock.message.update).toHaveBeenCalledWith({
        where: { id: 'msg-1' },
        data: { telegramMessageId: 101 },
      });
    });

    it('falls back to a new message with id backfill when Telegram rejects the edit', async () => {
      prismaMock.message.findUnique.mockResolvedValue({
        telegramMessageId: 555,
      });
      senderMock.editMessageText.mockRejectedValue(
        new Error('Bad Request: chat not found'),
      );

      subject.next(
        makeChatEvent({ content: 'Step 2', channel: 'TELEGRAM', edited: true }),
      );
      await new Promise((r) => setImmediate(r));

      expect(senderMock.editMessageText).toHaveBeenCalledTimes(1);
      expect(senderMock.sendMessage).toHaveBeenCalledTimes(1);
      expect(prismaMock.message.update).toHaveBeenCalledWith({
        where: { id: 'msg-1' },
        data: { telegramMessageId: 101 },
      });
    });

    it('treats "message is not modified" as a successful edit without a duplicate', async () => {
      prismaMock.message.findUnique.mockResolvedValue({
        telegramMessageId: 555,
      });
      senderMock.editMessageText.mockRejectedValue(
        new Error('Bad Request: message is not modified'),
      );

      subject.next(
        makeChatEvent({ content: 'Step 2', channel: 'TELEGRAM', edited: true }),
      );
      await new Promise((r) => setImmediate(r));

      expect(senderMock.editMessageText).toHaveBeenCalledTimes(1);
      // The target message already shows this screen: no fallback duplicate.
      expect(senderMock.sendMessage).not.toHaveBeenCalled();
      expect(prismaMock.message.update).not.toHaveBeenCalled();
      expect(prismaMock.messageDeliveryError.create).not.toHaveBeenCalled();
    });

    it('does NOT forward when telegramBotId is null (mock target)', async () => {
      prismaMock.conversation.findUnique.mockResolvedValue({
        user: { id: 'user-1', telegramBotId: null, telegramChatId: null },
      });

      subject.next(makeChatEvent({ channel: 'TELEGRAM' }));
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).not.toHaveBeenCalled();
    });

    it('does NOT forward when bot is inactive', async () => {
      prismaMock.telegramBot.findUnique.mockResolvedValue({
        id: 'bot-1',
        isActive: false,
        botToken: 'fake-token',
      });

      subject.next(makeChatEvent({ channel: 'TELEGRAM' }));
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).not.toHaveBeenCalled();
    });

    it('does NOT forward when telegramChatId is empty', async () => {
      prismaMock.conversation.findUnique.mockResolvedValue({
        user: { id: 'user-1', telegramBotId: 'bot-1', telegramChatId: null },
      });

      subject.next(makeChatEvent({ channel: 'TELEGRAM' }));
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).not.toHaveBeenCalled();
    });

    it('does NOT forward USER messages (only BOT)', async () => {
      subject.next(makeChatEvent({ senderRole: 'USER', channel: 'TELEGRAM' }));
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).not.toHaveBeenCalled();
    });

    it('filters out buttons with callbackData exceeding 64 bytes', async () => {
      const shortBtn = { title: 'OK', callbackData: 'short' };
      const longBtn = { title: 'Long', callbackData: 'x'.repeat(65) };

      prismaMock.conversation.findUnique.mockResolvedValue({
        user: { id: 'user-1', telegramBotId: 'bot-1', telegramChatId: '999' },
      });

      subject.next(
        makeChatEvent({ buttons: [shortBtn, longBtn], channel: 'TELEGRAM' }),
      );
      await new Promise((r) => setImmediate(r));

      expect(senderMock.sendMessage).toHaveBeenCalledWith(
        '999',
        'Hello from bot',
        [shortBtn],
      );
    });

    it('sends without keyboard when all buttons exceed 64 bytes', async () => {
      const longBtn = { title: 'Long', callbackData: 'x'.repeat(65) };

      prismaMock.conversation.findUnique.mockResolvedValue({
        user: { id: 'user-1', telegramBotId: 'bot-1', telegramChatId: '999' },
      });

      subject.next(makeChatEvent({ buttons: [longBtn], channel: 'TELEGRAM' }));
      await new Promise((r) => setImmediate(r));

      // Empty array after filter → undefined passed (falsy length check).
      expect(senderMock.sendMessage).toHaveBeenCalledWith(
        '999',
        'Hello from bot',
        undefined,
      );
    });

    it('records a MessageDeliveryError row and publishes a DELIVERY_ERROR event when Telegram rejects the send (design D13)', async () => {
      senderMock.sendMessage.mockRejectedValue(
        new Error('Bad Request: message text is empty'),
      );

      subject.next(makeChatEvent({ channel: 'TELEGRAM' }));
      await new Promise((r) => setImmediate(r));

      // The full technical text lands on the row for the operator console.
      expect(prismaMock.messageDeliveryError.create).toHaveBeenCalledWith({
        data: {
          messageId: 'msg-1',
          channel: 'TELEGRAM',
          error: 'Bad Request: message text is empty',
        },
      });
      // The failure is published back on the bus: kind DELIVERY_ERROR, null
      // channel (never re-forwarded) and the error snapshot attached.
      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: 'conv-1',
          messageId: 'msg-1',
          kind: 'DELIVERY_ERROR',
          channel: null,
          deliveryError: {
            channel: 'TELEGRAM',
            error: 'Bad Request: message text is empty',
            createdAt: expect.any(String),
          },
        }),
      );
    });

    it('never re-processes DELIVERY_ERROR events (echo guard)', async () => {
      subject.next(
        makeChatEvent({
          kind: 'DELIVERY_ERROR',
          channel: null,
          deliveryError: {
            channel: 'TELEGRAM',
            error: 'Bad Request: message text is empty',
            createdAt: new Date().toISOString(),
          },
        }),
      );
      await new Promise((r) => setImmediate(r));

      // The gate runs before any lookup or send.
      expect(prismaMock.conversation.findUnique).not.toHaveBeenCalled();
      expect(senderMock.sendMessage).not.toHaveBeenCalled();
    });

    it('still publishes the DELIVERY_ERROR event when recording the row fails (best effort)', async () => {
      senderMock.sendMessage.mockRejectedValue(
        new Error('Bad Request: message text is empty'),
      );
      prismaMock.messageDeliveryError.create.mockRejectedValue(
        new Error('db unavailable'),
      );

      subject.next(makeChatEvent({ channel: 'TELEGRAM' }));
      await new Promise((r) => setImmediate(r));

      expect(chatEventsMock.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'DELIVERY_ERROR',
          messageId: 'msg-1',
          deliveryError: expect.objectContaining({
            error: 'Bad Request: message text is empty',
          }),
        }),
      );
    });
  });

  // ─── Incoming ─────────────────────────────────────────────────────────────

  describe('incoming (Telegram → internal)', () => {
    const validSecret = 'webhook-secret-abc';

    beforeEach(() => {
      prismaMock.telegramBot.findUnique.mockResolvedValue({
        id: 'bot-1',
        name: 'Kaufman Bot',
        webhookSecret: validSecret,
        isActive: true,
        botToken: 'fake-token',
        pluginType: 'CHAT',
      });
    });

    it('returns false when secret does not match', async () => {
      const result = await service.handleUpdate(
        'bot-1',
        { message: { text: 'hi', chat: { id: 1 } } } as any,
        'wrong',
      );
      expect(result).toBe(false);
    });

    it('returns false when bot not found', async () => {
      prismaMock.telegramBot.findUnique.mockResolvedValue(null);
      const result = await service.handleUpdate(
        'missing',
        {} as any,
        validSecret,
      );
      expect(result).toBe(false);
    });

    it('ignores update when bot is inactive', async () => {
      prismaMock.telegramBot.findUnique.mockResolvedValue({
        id: 'bot-1',
        name: 'Kaufman Bot',
        webhookSecret: validSecret,
        isActive: false,
        botToken: 'fake-token',
        pluginType: 'CHAT',
      });

      const result = await service.handleUpdate(
        'bot-1',
        { message: { text: 'hello', chat: { id: 123 } } } as any,
        validSecret,
      );
      expect(result).toBe(true); // handled (by ignoring)
      expect(chatServiceMock.sendMessage).not.toHaveBeenCalled();
    });

    describe('plugin type routing', () => {
      const authBot = {
        id: 'bot-auth',
        name: 'Auth Bot',
        webhookSecret: validSecret,
        isActive: true,
        botToken: 'auth-token',
        pluginType: 'AUTH',
      };

      it('routes an AUTH bot update to the AUTH handler, not the chat bridge', async () => {
        prismaMock.telegramBot.findUnique.mockResolvedValue(authBot);
        const update = {
          message: {
            text: '/start raw-hash',
            chat: { id: 500 },
            from: { id: 500 },
          },
        } as any;

        const result = await service.handleUpdate(
          'bot-auth',
          update,
          validSecret,
        );

        expect(result).toBe(true);
        expect(authHandlerMock.handle).toHaveBeenCalledWith({
          botId: 'bot-auth',
          botToken: 'auth-token',
          botName: 'Auth Bot',
          update,
        });
        expect(chatServiceMock.sendMessage).not.toHaveBeenCalled();
        expect(chatServiceMock.submitButtonCallback).not.toHaveBeenCalled();
        expect(bindingMock.consumeToken).not.toHaveBeenCalled();
      });

      it('checks the secret before routing to the AUTH handler', async () => {
        prismaMock.telegramBot.findUnique.mockResolvedValue(authBot);

        const result = await service.handleUpdate(
          'bot-auth',
          { message: { text: '/start raw-hash', chat: { id: 500 } } } as any,
          'wrong',
        );

        expect(result).toBe(false);
        expect(authHandlerMock.handle).not.toHaveBeenCalled();
      });

      it('ignores updates for an inactive AUTH bot', async () => {
        prismaMock.telegramBot.findUnique.mockResolvedValue({
          ...authBot,
          isActive: false,
        });

        const result = await service.handleUpdate(
          'bot-auth',
          { message: { text: '/start raw-hash', chat: { id: 500 } } } as any,
          validSecret,
        );

        expect(result).toBe(true);
        expect(authHandlerMock.handle).not.toHaveBeenCalled();
      });

      it('keeps CHAT bots on the existing bridge logic without calling the AUTH handler', async () => {
        const update = {
          message: { text: 'hello', chat: { id: 12345 }, message_id: 1 },
        } as any;
        prismaMock.user.findFirst.mockResolvedValue({
          id: 'user-1',
          telegramBotId: 'bot-1',
          telegramChatId: '12345',
        });

        await service.handleUpdate('bot-1', update, validSecret);

        expect(authHandlerMock.handle).not.toHaveBeenCalled();
        expect(chatServiceMock.sendMessage).toHaveBeenCalledTimes(1);
      });

      describe('MIXED bots', () => {
        const mixedBot = {
          id: 'bot-mixed',
          name: 'Mixed Bot',
          webhookSecret: validSecret,
          isActive: true,
          botToken: 'mixed-token',
          pluginType: 'MIXED',
        };

        it('routes regular text to the chat bridge without calling the AUTH handler', async () => {
          prismaMock.telegramBot.findUnique.mockResolvedValue(mixedBot);
          prismaMock.user.findFirst.mockResolvedValue({
            id: 'user-1',
            telegramBotId: 'bot-mixed',
            telegramChatId: '12345',
          });

          await service.handleUpdate(
            'bot-mixed',
            {
              message: { text: 'hello', chat: { id: 12345 }, message_id: 1 },
            } as any,
            validSecret,
          );

          expect(authHandlerMock.handle).not.toHaveBeenCalled();
          expect(chatServiceMock.sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'user-1' }),
            'hello',
            expect.objectContaining({
              channel: 'TELEGRAM',
              botName: 'Mixed Bot',
              telegramMessageId: 1,
            }),
          );
        });

        it('binds a chat token without involving the AUTH handler', async () => {
          prismaMock.telegramBot.findUnique.mockResolvedValue(mixedBot);
          bindingMock.consumeToken.mockResolvedValue(true);
          const boundUser = {
            id: 'user-1',
            telegramBotId: 'bot-mixed',
            telegramChatId: '500',
          };
          prismaMock.user.findFirst.mockResolvedValue(boundUser);

          await service.handleUpdate(
            'bot-mixed',
            {
              message: { text: '/start binding-token', chat: { id: 500 } },
            } as any,
            validSecret,
          );

          expect(bindingMock.consumeToken).toHaveBeenCalledWith(
            'binding-token',
            '500',
          );
          expect(authHandlerMock.handle).not.toHaveBeenCalled();
          expect(chatServiceMock.sendStartMenu).toHaveBeenCalledWith(
            boundUser,
            {
              channel: 'TELEGRAM',
              botName: 'Mixed Bot',
            },
          );
        });

        it('delegates a non-binding /start payload to the AUTH handler', async () => {
          prismaMock.telegramBot.findUnique.mockResolvedValue(mixedBot);
          bindingMock.consumeToken.mockResolvedValue(false);
          const update = {
            message: {
              text: '/start login-hash',
              chat: { id: 500 },
              from: { id: 500 },
            },
          } as any;

          await service.handleUpdate('bot-mixed', update, validSecret);

          expect(bindingMock.consumeToken).toHaveBeenCalledWith(
            'login-hash',
            '500',
          );
          expect(authHandlerMock.handle).toHaveBeenCalledWith({
            botId: 'bot-mixed',
            botToken: 'mixed-token',
            botName: 'Mixed Bot',
            update,
          });
          expect(chatServiceMock.sendMessage).not.toHaveBeenCalled();
          expect(chatServiceMock.sendStartMenu).not.toHaveBeenCalled();
        });

        it('routes callback queries to the chat bridge', async () => {
          prismaMock.telegramBot.findUnique.mockResolvedValue(mixedBot);
          prismaMock.user.findFirst.mockResolvedValue({
            id: 'user-1',
            telegramBotId: 'bot-mixed',
            telegramChatId: '12345',
          });

          await service.handleUpdate(
            'bot-mixed',
            {
              callback_query: {
                id: 'cb-1',
                data: 'action:go',
                message: { chat: { id: 12345 }, message_id: 9 },
              },
            } as any,
            validSecret,
          );

          expect(authHandlerMock.handle).not.toHaveBeenCalled();
          expect(senderMock.answerCallbackQuery).toHaveBeenCalledWith('cb-1');
          expect(chatServiceMock.submitButtonCallback).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'user-1' }),
            { callbackData: 'action:go' },
            expect.objectContaining({
              channel: 'TELEGRAM',
              botName: 'Mixed Bot',
            }),
          );
        });
      });
    });

    describe('/start <token>', () => {
      it('consumes the binding token and sends the start menu', async () => {
        const boundUser = {
          id: 'user-1',
          telegramBotId: 'bot-1',
          telegramChatId: '500',
        };
        prismaMock.user.findFirst.mockResolvedValue(boundUser);
        const update = {
          message: { text: '/start abc123', chat: { id: 500 } },
        } as any;

        await service.handleUpdate('bot-1', update, validSecret);

        expect(bindingMock.consumeToken).toHaveBeenCalledWith('abc123', '500');
        expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
          where: { telegramBotId: 'bot-1', telegramChatId: '500' },
        });
        expect(chatServiceMock.sendStartMenu).toHaveBeenCalledWith(boundUser, {
          channel: 'TELEGRAM',
          botName: 'Kaufman Bot',
        });
        // The old plain confirmation text is gone.
        expect(senderMock.sendMessage).not.toHaveBeenCalled();
      });

      it('replies with error message when token is invalid', async () => {
        bindingMock.consumeToken.mockResolvedValue(false);
        const update = {
          message: { text: '/start expired-token', chat: { id: 600 } },
        } as any;

        await service.handleUpdate('bot-1', update, validSecret);

        expect(senderMock.sendMessage).toHaveBeenCalledWith(
          '600',
          '⚠️ Invalid or expired token.',
        );
        expect(chatServiceMock.sendStartMenu).not.toHaveBeenCalled();
      });
    });

    describe('text message from bound user', () => {
      const mockUser = {
        id: 'user-1',
        telegramBotId: 'bot-1',
        telegramChatId: '12345',
      };

      beforeEach(() => {
        prismaMock.user.findFirst.mockResolvedValue(mockUser);
      });

      it('delegates to ChatService.sendMessage with the message_id snapshot', async () => {
        const update = {
          message: {
            text: 'hello world',
            chat: { id: 12345 },
            message_id: 77,
          },
        } as any;

        await service.handleUpdate('bot-1', update, validSecret);

        expect(chatServiceMock.sendMessage).toHaveBeenCalledWith(
          mockUser,
          'hello world',
          {
            channel: 'TELEGRAM',
            botName: 'Kaufman Bot',
            telegramMessageId: 77,
          },
        );
      });

      it('ignores message from unbound chatId', async () => {
        prismaMock.user.findFirst.mockResolvedValue(null);
        const update = {
          message: { text: 'orphan', chat: { id: 99999 } },
        } as any;

        await service.handleUpdate('bot-1', update, validSecret);

        expect(chatServiceMock.sendMessage).not.toHaveBeenCalled();
      });
    });

    describe('callback_query from bound user', () => {
      const mockUser = {
        id: 'user-1',
        telegramBotId: 'bot-1',
        telegramChatId: '12345',
      };

      beforeEach(() => {
        prismaMock.user.findFirst.mockResolvedValue(mockUser);
      });

      it('answers callback and delegates to submitButtonCallback', async () => {
        const update = {
          callback_query: {
            id: 'cq-1',
            data: 'settings:language:ru',
            message: { chat: { id: 12345 }, message_id: 88 },
            from: { id: 12345 },
          },
        } as any;

        await service.handleUpdate('bot-1', update, validSecret);

        expect(senderMock.answerCallbackQuery).toHaveBeenCalledWith('cq-1');
        expect(chatServiceMock.submitButtonCallback).toHaveBeenCalledWith(
          mockUser,
          {
            callbackData: 'settings:language:ru',
          },
          {
            channel: 'TELEGRAM',
            botName: 'Kaufman Bot',
            telegramMessageId: 88,
          },
        );
      });

      it('passes a null message_id snapshot when the callback message is unavailable', async () => {
        const update = {
          callback_query: {
            id: 'cq-3',
            data: 'ping',
            from: { id: 12345 },
          },
        } as any;

        await service.handleUpdate('bot-1', update, validSecret);

        expect(chatServiceMock.submitButtonCallback).toHaveBeenCalledWith(
          mockUser,
          { callbackData: 'ping' },
          {
            channel: 'TELEGRAM',
            botName: 'Kaufman Bot',
            telegramMessageId: null,
          },
        );
      });

      it('ignores callback from unbound chatId', async () => {
        prismaMock.user.findFirst.mockResolvedValue(null);
        const update = {
          callback_query: {
            id: 'cq-2',
            data: 'ping',
            message: { chat: { id: 77777 } },
            from: { id: 77777 },
          },
        } as any;

        await service.handleUpdate('bot-1', update, validSecret);

        expect(chatServiceMock.submitButtonCallback).not.toHaveBeenCalled();
      });
    });
  });
});
