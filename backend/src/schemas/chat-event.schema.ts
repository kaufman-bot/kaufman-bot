import { z } from 'zod';
import type { ChatEvent } from '../domain/interfaces/chat-event.interface.js';
import { storedButtonsSchema } from './stored-buttons.schema.js';

/**
 * Mapper schema: the persisted message fields plus the bus envelope context
 * → the `ChatEvent` published on the in-memory event bus (design D2). The
 * button keyboard is normalized through `storedButtonsSchema` and optional
 * snapshot columns collapse to null.
 *
 * Mappers run on trusted internal data — a shape mismatch here is a
 * programming bug and surfaces as a `ZodError` (500 with server log via
 * the global filter), not as a client validation error. That is why this
 * schema is applied with `.parse()` and never with `parseOrThrow`.
 */
export const chatEventSchema = z
  .object({
    conversationId: z.string(),
    messageId: z.string(),
    senderRole: z.string(),
    content: z.string(),
    createdAt: z.string(),
    kind: z.enum(['TEXT', 'BUTTON']),
    buttons: z.unknown().optional(),
    channel: z.string().nullable().optional(),
    botName: z.string().nullable().optional(),
    operatorEmail: z.string().nullable().optional(),
  })
  .transform((event): ChatEvent => ({
    conversationId: event.conversationId,
    messageId: event.messageId,
    senderRole: event.senderRole as 'USER' | 'BOT',
    content: event.content,
    createdAt: event.createdAt,
    kind: event.kind,
    buttons: storedButtonsSchema.parse(event.buttons),
    channel: (event.channel as 'WEB' | 'TELEGRAM' | null) ?? null,
    botName: event.botName ?? null,
    operatorEmail: event.operatorEmail ?? null,
  }));

/** Trusted input of {@link chatEventSchema} (message fields plus the bus envelope context). */
export type ChatEventInput = z.input<typeof chatEventSchema>;
