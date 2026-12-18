import { BadRequestException } from '@nestjs/common';
import { TAXI_CAR_BUSY_STATUSES } from '../../constants/taxi.constants.js';
import type {
  TaxiCar,
  TaxiDriver,
  TaxiExtraService,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Prisma include shared by the driver and car services (nested cars). */
export const driverInclude = {
  cars: { include: { features: true } },
} as const;

/** Driver row with the nested cars (and their features) included. */
export type TaxiDriverWithCars = TaxiDriver & {
  cars: (TaxiCar & { features: TaxiExtraService[] })[];
};

/**
 * Occupancy criterion shared with `TaxiCarAssignmentService` (design D11):
 * a car is busy while it holds a NEW/CONFIRMED order. Both the driver and
 * the car CRUD services veto deletions with it.
 */
export async function ensureCarsNotBusy(
  prisma: PrismaService,
  carIds: string[],
): Promise<void> {
  if (carIds.length === 0) {
    return;
  }
  const busy = await prisma.taxiOrder.count({
    where: {
      carId: { in: carIds },
      status: { in: TAXI_CAR_BUSY_STATUSES },
    },
  });
  if (busy > 0) {
    throw new BadRequestException(
      'Car is busy with an active taxi order and cannot be deleted',
    );
  }
}
