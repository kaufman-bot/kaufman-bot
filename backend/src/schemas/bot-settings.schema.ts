import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';

/**
 * Per-bot settings: a plain JSON object or `null` (the Prisma `DbNull`
 * conversion stays in the service). Anything else rejects.
 */
export const botSettingsSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    if (value !== null && (typeof value !== 'object' || Array.isArray(value))) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.TELEGRAM_BOT_SETTINGS_INVALID,
      });
    }
  })
  .transform((value) => value as Record<string, unknown> | null);
