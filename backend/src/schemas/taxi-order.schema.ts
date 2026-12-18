import { z } from 'zod';
import { ERROR_MESSAGES } from '../errors/error-messages.js';
import type { TaxiOrderStatus } from '../generated/prisma/client.js';

/**
 * Statuses admins may set on a submitted order via the orders API; the
 * wizard-internal DRAFT status is never accepted from a client.
 */
const PATCHABLE_STATUSES = [
  'NEW',
  'CONFIRMED',
  'COMPLETED',
  'CANCELLED',
] as const;

/** Admin-facing order status: one of the PATCHABLE uppercase names. */
export const taxiOrderStatusSchema = z
  .unknown()
  .check((ctx) => {
    const { value } = ctx;
    if (
      typeof value !== 'string' ||
      !PATCHABLE_STATUSES.includes(value as (typeof PATCHABLE_STATUSES)[number])
    ) {
      ctx.issues.push({
        code: 'custom',
        input: value,
        message: ERROR_MESSAGES.TAXI_ORDER_STATUS_INVALID,
      });
    }
  })
  .transform((value) => value as TaxiOrderStatus);
