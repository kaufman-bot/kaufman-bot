import { z } from 'zod';
import { DELIVERY_FAILURE_NOTICE } from '../constants/delivery.constants.js';
import type { KeyboardButtonDto } from '../crud/dto/keyboard.dto.js';
import { ChatStreamEventDto, MessageQuoteDto } from '../domain/dto/chat.dto.js';
import { deriveDeliveredTo } from '../domain/services/message-channel.service.js';

/**
 * Mapper schema: a `ChatEvent` from the bus → the SSE event contract of
 * /chat/stream. The full reply snapshot is stripped to the user-facing
 * {id, senderRole, content} quote, `deliveredTo` is derived from the
 * channel snapshot, and optional bus fields collapse to the DTO defaults.
 *
 * Delivery failures (design D13) are sanitized here: a DELIVERY_ERROR event
 * reaches the user stream only as its message fields plus the friendly
 * `deliveryNotice` — the raw `deliveryError` payload (technical text) is
 * deliberately NOT declared in the input object, so Zod strips it before
 * the DTO is built. Admins receive it via the mock-bot console stream.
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
    kind: z.string().optional(),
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
        // Sanitized on purpose (design D13): the user stream learns that
        // delivery failed, never how it failed technically.
        deliveryNotice:
          event.kind === 'DELIVERY_ERROR' ? DELIVERY_FAILURE_NOTICE : null,
        createdAt: event.createdAt,
      }),
  );

/** Trusted input of {@link chatStreamEventSchema} (the bus `ChatEvent`). */
export type ChatStreamEventInput = z.input<typeof chatStreamEventSchema>;
