import { Injectable } from '@nestjs/common';
import { TAXI_CAR_BUSY_STATUSES } from '../../../constants/taxi.constants.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../prisma/prisma.service.js';

/**
 * Use-case service that picks a free car for a submitted order (design D11):
 * - capacity: `seats >= passengerCount` — skipped when the draft carries no
 *   live passenger-count answer (the system PAX step is disabled or its
 *   chosen option is off, design D5);
 * - color: an optional exact match on `car.color` from the live answer of a
 *   dynamic step flagged `affectsCarMatching`; a car without a color never
 *   matches
 *   (design D5);
 * - equipment: the car must provide every requested car-feature service;
 * - both car and driver must be active;
 * - "free": no NEW/CONFIRMED order holds the car (TAXI_CAR_BUSY_STATUSES);
 * - best-fit: minimal sufficient seats, ties broken by earlier creation.
 */
@Injectable()
export class TaxiCarAssignmentService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Returns the best free car (with its driver and features) or `null` when
   * no car satisfies the request. Runs inside the caller's transaction when
   * a `tx` client is passed (wizard confirmation).
   */
  async findFreeCar(
    passengerCount: number | null,
    requiredFeatureIds: string[],
    color?: string | null,
    tx?: Prisma.TransactionClient | PrismaService,
  ) {
    const db = tx ?? this.prisma;
    const candidates = await db.taxiCar.findMany({
      where: {
        isActive: true,
        driver: { isActive: true },
        ...(passengerCount !== null ? { seats: { gte: passengerCount } } : {}),
        ...(color ? { color } : {}),
        AND: requiredFeatureIds.map((id) => ({
          features: { some: { id } },
        })),
      },
      orderBy: [{ seats: 'asc' }, { createdAt: 'asc' }],
      include: { driver: true, features: true },
    });
    for (const car of candidates) {
      const busy = await db.taxiOrder.count({
        where: {
          carId: car.id,
          status: { in: TAXI_CAR_BUSY_STATUSES },
        },
      });
      if (busy === 0) {
        return car;
      }
    }
    return null;
  }
}
