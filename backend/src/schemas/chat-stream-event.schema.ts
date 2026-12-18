import { z } from 'zod';
import type { KeyboardButtonDto } from '../crud/dto/keyboard.dto.js';
import { ChatStreamEventDto, MessageQuoteDto } from '../domain/dto/chat.dto.js';
import { deriveDeliveredTo } from '../domain/services/message-channel.service.js';

/**
 * Mapper schema: a `ChatEvent` from the bus → the SSE event contract of
 * /chat/stream. The full reply snapshot is stripped to the user-facing
 * {id, senderRole, content} quote, `deliveredTo` is derived from the
 * channel snapshot, and optional bus fields collapse to the DTO defaults.
 *
 * Mappers run on trusted internal data — a shape mismatch here is a
 * programming bug and surfaces as a `ZodError` (500 with server log via
 * the global filter), not as a client validation error. That is why this
 * schema is applied with `.parse()` and never with `parseOrThrow`.
 */
export const chatStreamEventSchema = z
  .object({
    conversationId: z.string(),
    messageId: z.string(),
    senderRole: z.string(),
    content: z.string(),
    createdAt: z.string(),
    buttons: z.unknown().nullable().optional(),
    channel: z.string().nullable().optional(),
    botName: z.string().nullable().optional(),
    operatorEmail: z.string().nullable().optional(),
    edited: z.boolean().optional(),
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
    (event): ChatStreamEventDto =>
      new ChatStreamEventDto({
        messageId: event.messageId,
        conversationId: event.conversationId,
        senderRole: event.senderRole as 'USER' | 'BOT',
        content: event.content,
        buttons: (event.buttons as KeyboardButtonDto[] | null) ?? null,
        channel: (event.channel as 'WEB' | 'TELEGRAM' | null) ?? null,
        botName: event.botName ?? null,
        operatorEmail: event.operatorEmail ?? null,
        edited: event.edited ?? false,
        replyTo: event.replyTo
          ? new MessageQuoteDto({
              id: event.replyTo.id,
              senderRole: event.replyTo.senderRole as 'USER' | 'BOT',
              content: event.replyTo.content,
            })
          : null,
        deliveredTo: deriveDeliveredTo(
          (event.channel as 'WEB' | 'TELEGRAM' | null) ?? null,
          event.senderRole as 'USER' | 'BOT',
        ),
        createdAt: event.createdAt,
      }),
  );

/** Trusted input of {@link chatStreamEventSchema} (the bus `ChatEvent`). */
export type ChatStreamEventInput = z.input<typeof chatStreamEventSchema>;
