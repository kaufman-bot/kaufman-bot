import { z } from 'zod';
import type { AuthProfileUserDto } from '../domain/dto/auth.dto.js';

/**
 * Mapper schema: a Prisma `User` row plus the resolved Telegram bot name
 * → the profile contract of the auth responses. Fields outside the
 * contract (password hash, timestamps) are stripped by the schema.
 *
 * Mappers run on trusted internal data — a shape mismatch here is a
 * programming bug and surfaces as a `ZodError` (500 with server log via
 * the global filter), not as a client validation error. That is why this
 * schema is applied with `.parse()` and never with `parseOrThrow`.
 */
export const profileUserSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    role: z.string(),
    isActive: z.boolean(),
    timezone: z.string().nullable(),
    language: z.string(),
    telegramBotId: z.string().nullable(),
    telegramBotName: z.string().nullable(),
  })
  .transform((profile): AuthProfileUserDto => profile);

/** Trusted input of {@link profileUserSchema} (the Prisma row plus the bot name). */
export type ProfileUserInput = z.input<typeof profileUserSchema>;
