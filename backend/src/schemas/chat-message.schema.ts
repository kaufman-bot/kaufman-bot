import { z } from 'zod';
import { ChatMessageDto, MessageQuoteDto } from '../domain/dto/chat.dto.js';
import { deriveDeliveredTo } from '../domain/services/message-channel.service.js';
import { storedButtonsSchema } from './stored-buttons.schema.js';

/**
 * Mapper schema: a Prisma `Message` row (optionally with the joined quoted
 * message) → the history contract of the chat API. Fields outside the
 * contract (kind, telegramMessageId, replyToId, timestamps) are stripped;
 * `deliveredTo` is derived from the channel snapshot via `deriveDeliveredTo`
 * and the button keyboard is normalized through `storedButtonsSchema`.
 *
 * Mappers run on trusted internal data — a shape mismatch here is a
 * programming bug and surfaces as a `ZodError` (500 with server log via
 * the global filter), not as a client validation error. That is why this
 * schema is applied with `.parse()` and never with `parseOrThrow`.
 */
export const chatMessageSchema = z
  .object({
    id: z.string(),
    conversationId: z.string(),
    senderRole: z.string(),
    content: z.string(),
    buttons: z.unknown().optional(),
    readAt: z.date().nullable(),
    createdAt: z.date(),
    channel: z.string().nullable().optional(),
    botName: z.string().nullable().optional(),
    operatorEmail: z.string().nullable().optional(),
    replyTo: z
      .object({
        id: z.string(),
        senderRole: z.string(),
        content: z.string(),
      })
      .nullable()
      .optional(),
  })
  .transform(
    (message): ChatMessageDto =>
      new ChatMessageDto({
        id: message.id,
        conversationId: message.conversationId,
        senderRole: message.senderRole as 'USER' | 'BOT',
        content: message.content,
        buttons: storedButtonsSchema.parse(message.buttons),
        channel: (message.channel as 'WEB' | 'TELEGRAM' | null) ?? null,
        botName: message.botName ?? null,
        operatorEmail: message.operatorEmail ?? null,
        replyTo: message.replyTo
          ? new MessageQuoteDto({
              id: message.replyTo.id,
              senderRole: message.replyTo.senderRole as 'USER' | 'BOT',
              content: message.replyTo.content,
            })
          : null,
        deliveredTo: deriveDeliveredTo(
          (message.channel as 'WEB' | 'TELEGRAM' | null) ?? null,
          message.senderRole as 'USER' | 'BOT',
        ),
        readAt: message.readAt?.toISOString() ?? null,
        createdAt: message.createdAt.toISOString(),
      }),
  );

/** Trusted input of {@link chatMessageSchema} (the Prisma `Message` row plus the joined quote). */
export type ChatMessageInput = z.input<typeof chatMessageSchema>;
