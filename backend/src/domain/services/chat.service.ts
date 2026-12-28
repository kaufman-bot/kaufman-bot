import { Injectable, Logger } from '@nestjs/common';
import { Observable } from 'rxjs';
import { filter } from 'rxjs/operators';
import { ConflictError, NotFoundError } from '../../errors/app-error.js';
import { ERROR_CODES } from '../../errors/error-codes.js';
import { ERROR_MESSAGES } from '../../errors/error-messages.js';
import { parseOrThrow } from '../../errors/zod-parse.js';
import type { Message, User } from '../../generated/prisma/client.js';
import {
  MessageChannel,
  MessageKind,
  MessageSenderRole,
} from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  callbackDataErrorCode,
  callbackDataSchema,
} from '../../schemas/callback-data.schema.js';
import { chatEventSchema } from '../../schemas/chat-event.schema.js';
import { chatMessageSchema } from '../../schemas/chat-message.schema.js';
import { chatStreamEventSchema } from '../../schemas/chat-stream-event.schema.js';
import {
  messageContentErrorCode,
  messageContentSchema,
} from '../../schemas/message-content.schema.js';
import {
  ButtonCallbackRequestDto,
  ChatMessageDto,
  ChatStreamEventDto,
} from '../dto/chat.dto.js';
import type { ChatEvent } from '../interfaces/chat-event.interface.js';
import type { MessageSource } from '../interfaces/message-source.interface.js';
import type { BotPluginSourceKind } from '../plugins/bot-plugin.interface.js';
import { BotPluginsService } from '../plugins/bot-plugins.service.js';
import { ChatEventsService } from './chat-events.service.js';

/**
 * User-side chat use cases: retrieve conversation history, send messages,
 * handle button callbacks, and stream real-time events. The conversation
 * is created lazily on the first message from the user. Every regular user
 * text message is dispatched to the bot plugins (outbox task); button
 * callbacks deliberately bypass that pipeline so a click never triggers an
 * automatic bot reply, and are filtered out of the user's own history and
 * SSE stream so the click does not echo back to them (see specs/user-chat).
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly chatEvents: ChatEventsService,
    private readonly botPlugins: BotPluginsService,
  ) {}

  /**
   * Returns the message history for the authenticated user's conversation,
   * ordered by creation time ascending. Callback messages (`kind=BUTTON`)
   * are excluded so the user never sees their own button clicks echoed
   * back. Marks all bot messages as read (the user is viewing them).
   * Returns an empty array when no conversation exists yet.
   *
   * Delivery-failure rows are joined so the mapper can flag failed
   * deliveries with the sanitized `deliveryNotice` (design D13) — the raw
   * technical text never reaches this user-facing contract.
   */
  async getHistory(user: User): Promise<ChatMessageDto[]> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { userId: user.id },
      include: {
        messages: {
          where: { kind: { not: MessageKind.BUTTON } },
          orderBy: { createdAt: 'asc' },
          include: {
            replyTo: { select: { id: true, senderRole: true, content: true } },
            deliveryErrors: true,
          },
        },
      },
    });

    if (!conversation) {
      return [];
    }

    // Mark all bot messages as read (user is viewing the history)
    await this.prisma.message.updateMany({
      where: {
        conversationId: conversation.id,
        senderRole: MessageSenderRole.BOT,
        readAt: null,
      },
      data: { readAt: new Date() },
    });

    return conversation.messages.map((msg) => chatMessageSchema.parse(msg));
  }

  /**
   * Sends a message on behalf of the authenticated user. Creates the
   * conversation lazily if it does not exist yet. The message and its
   * plugin-dispatch task are persisted atomically (see BotPluginTask).
   * Returns the persisted message and publishes a real-time event.
   * `source` records where the user wrote from; it defaults to the web chat.
   */
  async sendMessage(
    user: User,
    content: string,
    source: MessageSource = { channel: 'WEB' },
  ): Promise<ChatMessageDto> {
    await this.assertTransportActive(user);

    const trimmed = parseOrThrow(
      messageContentSchema,
      content,
      messageContentErrorCode,
    );

    // Lazy conversation creation: upsert ensures idempotency
    const conversation = await this.prisma.conversation.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });

    // Atomic acceptance: the message and its plugin-dispatch task are
    // created in one transaction, so a crash or a DB failure can never leave
    // a persisted message without its outbox task — the task is what
    // guarantees the plugin processing is finished (or retried) across
    // server restarts.
    const message = await this.createMessageWithTask({
      conversationId: conversation.id,
      senderRole: MessageSenderRole.USER,
      kind: MessageKind.TEXT,
      content: trimmed,
      ...this.snapshotSource(source),
    });

    const dto = chatMessageSchema.parse(message);
    this.chatEvents.publish(
      chatEventSchema.parse({
        conversationId: conversation.id,
        messageId: message.id,
        senderRole: message.senderRole,
        content: message.content,
        createdAt: dto.createdAt,
        kind: 'TEXT',
        buttons: message.buttons,
        channel: message.channel,
        botName: message.botName,
        operatorEmail: message.operatorEmail,
      }),
    );
    await this.dispatchToPlugins(
      conversation.id,
      user,
      trimmed,
      message.id,
      'TEXT',
      message.channel,
    );

    return dto;
  }

  /**
   * Delivers the main menu as a new BOT message without a user trigger —
   * used after a successful Telegram binding (`/start <token>`, design D5).
   * No operator and no outbox: the menu is built from the registered
   * plugins, persisted with its button snapshot and channel snapshot, and
   * published for the outgoing Telegram bridge to deliver.
   */
  async sendStartMenu(
    user: User,
    source: { channel: 'WEB' } | { channel: 'TELEGRAM'; botName: string } = {
      channel: 'WEB',
    },
  ): Promise<ChatMessageDto> {
    const menu = this.botPlugins.buildMainMenu(user);
    const conversation = await this.prisma.conversation.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });
    const channel =
      source.channel === 'TELEGRAM'
        ? MessageChannel.TELEGRAM
        : MessageChannel.WEB;
    const botName = source.channel === 'TELEGRAM' ? source.botName : null;
    const message = await this.prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderRole: MessageSenderRole.BOT,
        kind: MessageKind.TEXT,
        content: menu.text,
        buttons: menu.buttons
          ? (menu.buttons as unknown as object)
          : undefined,
        channel,
        botName,
        operatorEmail: null,
      },
    });
    const dto = chatMessageSchema.parse(message);
    this.chatEvents.publish(
      chatEventSchema.parse({
        conversationId: conversation.id,
        messageId: message.id,
        senderRole: MessageSenderRole.BOT,
        content: message.content,
        createdAt: dto.createdAt,
        kind: 'TEXT',
        buttons: message.buttons,
        channel: message.channel ?? null,
        botName: message.botName ?? null,
        operatorEmail: message.operatorEmail ?? null,
      }),
    );
    return dto;
  }

  /**
   * Handles a user pressing an inline keyboard button on a bot message.
   * Persists the payload as a USER message with `kind=BUTTON` — the
   * operator sees it in the console, the clicking user does NOT (see
   * `getHistory` and `streamEvents` filters).
   *
   * The click is dispatched to the plugins like any other user message, but
   * only plugins that declared `handlesCallbacks` are offered it, so a
   * payload colliding with a text-only trigger (e.g. `ping`) still produces
   * no reply. The reply — if any — arrives as a separate BOT event, which is
   * why this response stays the quiet callback DTO the frontend ignores.
   */
  async submitButtonCallback(
    user: User,
    dto: ButtonCallbackRequestDto,
    source: MessageSource = { channel: 'WEB' },
  ): Promise<ChatMessageDto> {
    await this.assertTransportActive(user);

    const callbackData = parseOrThrow(
      callbackDataSchema,
      dto?.callbackData,
      callbackDataErrorCode,
    );

    const conversation = await this.prisma.conversation.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });

    // The click and its processing task are committed together, so a crash
    // right after this point still leaves the recovery sweep able to deliver
    // the plugin reply (same invariant as a typed message).
    const message = await this.createMessageWithTask({
      conversationId: conversation.id,
      senderRole: MessageSenderRole.USER,
      kind: MessageKind.BUTTON,
      content: callbackData,
      ...this.snapshotSource(source),
    });

    const dtoResult = chatMessageSchema.parse(message);

    // Publish with kind=BUTTON; ChatController#streamEvents filters these
    // out before they reach the clicking user, but MockBotController's
    // streamAll keeps them so the console sees the click live.
    this.chatEvents.publish(
      chatEventSchema.parse({
        conversationId: conversation.id,
        messageId: message.id,
        senderRole: MessageSenderRole.USER,
        content: message.content,
        createdAt: dtoResult.createdAt,
        kind: 'BUTTON',
        buttons: null,
        channel: message.channel,
        botName: message.botName,
        operatorEmail: message.operatorEmail,
      }),
    );

    await this.dispatchToPlugins(
      conversation.id,
      user,
      callbackData,
      message.id,
      'BUTTON',
      message.channel,
    );

    return dtoResult;
  }

  /**
   * Persists an inbound user message (typed text or a button payload)
   * together with the `BotPluginTask` that guards its processing, in a single
   * transaction. Used by both `sendMessage` and `submitButtonCallback` so the
   * outbox invariant cannot be satisfied by one path and missed by the other.
   */
  private async createMessageWithTask(data: {
    conversationId: string;
    senderRole: MessageSenderRole;
    kind: MessageKind;
    content: string;
    channel: MessageChannel;
    botName: string | null;
    telegramMessageId: number | null;
  }): Promise<Message> {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.message.create({ data });
      await tx.botPluginTask.create({ data: { messageId: created.id } });
      return created;
    });
  }

  /**
   * Maps the transport source onto the message snapshot columns: the web
   * chat records `WEB` with no bot, Telegram records the receiving bot name
   * and the Telegram `message_id` snapshot (null when unavailable).
   */
  private snapshotSource(source: MessageSource): {
    channel: MessageChannel;
    botName: string | null;
    telegramMessageId: number | null;
  } {
    return source.channel === 'TELEGRAM'
      ? {
          channel: MessageChannel.TELEGRAM,
          botName: source.botName,
          telegramMessageId: source.telegramMessageId,
        }
      : {
          channel: MessageChannel.WEB,
          botName: null,
          telegramMessageId: null,
        };
  }

  /**
   * Returns an Observable that emits real-time chat events for the
   * authenticated user's conversation. Callback (kind=BUTTON) events are
   * filtered out so the user never sees their own click echoed back.
   */
  streamEvents(user: User): Observable<ChatStreamEventDto> {
    return new Observable<ChatStreamEventDto>((subscriber) => {
      // Suppress BUTTON events for the user's own stream. Centralised here
      // so both subscribe branches (conversation resolved eagerly vs lazily)
      // share the same suppression rule.
      const emitIfVisible = (event: ChatEvent): void => {
        if (event.kind === 'BUTTON') {
          return;
        }
        subscriber.next(chatStreamEventSchema.parse(event));
      };

      // First, resolve the user's conversation (may not exist yet)
      this.prisma.conversation
        .findUnique({ where: { userId: user.id } })
        .then((conversation) => {
          if (!conversation) {
            // No conversation yet; subscribe to all events and filter
            // for when a conversation is created for this user
            const sub = this.chatEvents
              .streamAll()
              .pipe(filter(() => true))
              .subscribe({
                next: (event) => {
                  // Check if this event is for a conversation that belongs to this user
                  this.prisma.conversation
                    .findUnique({ where: { id: event.conversationId } })
                    .then((conv) => {
                      if (conv && conv.userId === user.id) {
                        emitIfVisible(event);
                      }
                    });
                },
                error: (err) => subscriber.error(err),
                complete: () => subscriber.complete(),
              });
            return () => sub.unsubscribe();
          }

          // Conversation exists; subscribe to its events
          const sub = this.chatEvents
            .streamByConversation(conversation.id)
            .subscribe({
              next: (event) => emitIfVisible(event),
              error: (err) => subscriber.error(err),
              complete: () => subscriber.complete(),
            });
          return () => sub.unsubscribe();
        })
        .catch((err) => subscriber.error(err));
    });
  }

  /**
   * Retrieves a conversation by user ID. Throws the domain NotFoundError
   * (404) if the conversation does not exist. Used by MockBotService to
   * validate that the target user has a conversation.
   */
  async getConversationByUserId(userId: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { userId },
    });
    if (!conversation) {
      throw new NotFoundError(
        ERROR_CODES.CHAT_CONVERSATION_NOT_FOUND,
        ERROR_MESSAGES.CHAT_CONVERSATION_NOT_FOUND,
      );
    }
    return conversation;
  }

  /**
   * Passes a persisted user message to the plugin dispatcher together with
   * the trigger's channel snapshot (design D3): the plugin reply resolves its
   * delivery from the channel the trigger arrived from, not from the current
   * binding. A dispatcher failure (including a failed bot-reply persistence)
   * must never fail the user's own send: it is logged and the send response
   * stays successful.
   */
  private async dispatchToPlugins(
    conversationId: string,
    user: User,
    content: string,
    messageId: string,
    kind: BotPluginSourceKind,
    contextChannel: 'WEB' | 'TELEGRAM' | null,
  ): Promise<void> {
    try {
      await this.botPlugins.dispatchAndReply(
        conversationId,
        user,
        content,
        messageId,
        kind,
        contextChannel,
      );
    } catch (error) {
      this.logger.error(
        `Bot plugins dispatch failed for conversation ${conversationId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Transport gate (design D4): if the user is assigned to a Telegram bot
   * and that bot is disabled (isActive === false), throw the domain
   * ConflictError (409) before any message is written or dispatched.
   * Mock-target users (telegramBotId === null) and active-bot users pass
   * through unchanged.
   */
  private async assertTransportActive(user: User): Promise<void> {
    if (user.telegramBotId == null) return;

    const bot = await this.prisma.telegramBot.findUnique({
      where: { id: user.telegramBotId },
      select: { isActive: true },
    });

    // Bot was deleted (shouldn't happen due to SetNull FK, but defensive).
    if (!bot) return;

    if (!bot.isActive) {
      throw new ConflictError(
        ERROR_CODES.CHAT_TRANSPORT_DISABLED,
        ERROR_MESSAGES.CHAT_TRANSPORT_DISABLED,
      );
    }
  }
}
