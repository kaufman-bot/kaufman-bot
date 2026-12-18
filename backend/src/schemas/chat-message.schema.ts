import { z } from 'zod';
import { DELIVERY_FAILURE_NOTICE } from '../constants/delivery.constants.js';
import { ChatMessageDto, MessageQuoteDto } from '../domain/dto/chat.dto.js';
import { deriveDeliveredTo } from '../domain/services/message-channel.service.js';
import { storedButtonsSchema } from './stored-buttons.schema.js';

/**
 * Mapper schema: a Prisma `Message` row (optionally with the joined quoted
 * message and joined delivery-failure rows) → the history contract of the
 * chat API. Fields outside the contract (kind, telegramMessageId,
 * replyToId, timestamps) are stripped; `deliveredTo` is derived from the
 * channel snapshot via `deriveDeliveredTo` and the button keyboard is
 * normalized through `storedButtonsSchema`.
 *
 * Delivery failures (design D13) are sanitized here: the user contract only
 * learns THAT delivery failed (`deliveryNotice` with the friendly constant);
 * the raw technical text of the joined rows never enters the DTO. Admin
 * reads map the raw rows separately (MockBotService.toMessageDto).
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
    deliveryErrors: z
      .array(
        z.object({
          channel: z.string(),
          error: z.string(),
          createdAt: z.date(),
        }),
      )
      .nullable()
      .optional(),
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
        // Sanitized on purpose (design D13): the user contract learns that
        // delivery failed, never how it failed technically.
        deliveryNotice:
          (message.deliveryErrors?.length ?? 0) > 0
            ? DELIVERY_FAILURE_NOTICE
            : null,
        deliveryErrors: [],
        readAt: message.readAt?.toISOString() ?? null,
        createdAt: message.createdAt.toISOString(),
      }),
  );

/** Trusted input of {@link chatMessageSchema} (the Prisma `Message` row plus the joined quote and delivery failures). */
export type ChatMessageInput = z.input<typeof chatMessageSchema>;
