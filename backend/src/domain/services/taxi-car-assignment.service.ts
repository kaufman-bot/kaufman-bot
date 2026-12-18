import { Injectable } from '@nestjs/common';
import { TAXI_CAR_BUSY_STATUSES } from '../../constants/taxi.constants.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Use-case service that picks a free car for a submitted order (design D11):
 * - capacity: `seats >= passengerCount`;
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
    passengerCount: number,
    requiredFeatureIds: string[],
    tx?: Prisma.TransactionClient | PrismaService,
  ) {
    const db = tx ?? this.prisma;
    const candidates = await db.taxiCar.findMany({
      where: {
        isActive: true,
        driver: { isActive: true },
        seats: { gte: passengerCount },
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
