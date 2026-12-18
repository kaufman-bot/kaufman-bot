import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';
import { Role } from '../generated/prisma/client.js';

/**
 * Account role of an admin-managed user: trimmed, case insensitive, must be
 * a known `Role` key. Normalizes to the enum value (`ADMIN` / `USER`).
 */
export const roleSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    const role = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!Object.hasOwn(Role, role)) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.USER_ROLE_INVALID(Object.keys(Role)),
      });
    }
  })
  .transform((value) => {
    const role = (value as string).trim().toUpperCase();
    return Role[role as keyof typeof Role];
  });
