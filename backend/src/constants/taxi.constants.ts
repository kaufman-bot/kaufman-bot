import type { TaxiOrderStatus } from '../generated/prisma/client.js';

/**
 * Shared occupancy criterion (design D11): a car is busy while it holds a
 * NEW/CONFIRMED order. Used by the domain assignment service and by the crud
 * catalog service when it blocks deletion of busy cars/drivers. COMPLETED/
 * CANCELLED orders release their car automatically — no extra bookkeeping.
 * Lives in the shared constants layer so the crud zone does not depend on the
 * domain one (design D2).
 */
export const TAXI_CAR_BUSY_STATUSES: TaxiOrderStatus[] = ['NEW', 'CONFIRMED'];
